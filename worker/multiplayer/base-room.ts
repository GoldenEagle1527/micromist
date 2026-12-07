/**
 * Durable Object facade for the shared room shell.
 *
 * - DO name: `gameSlug:code` (via getByName)
 * - Persist, HTTP mailbox, join/claim, wire, and disconnect live in room-*.ts
 * - Per-game: GameRoomAdapter from registry
 */
import { DurableObject } from "cloudflare:workers";
import { parseRoomId } from "../../shared/multiplayer";
import type { RoomHost } from "./adapter";
import { overlayLiveSockets } from "./presence";
import { getGameAdapterFactory } from "./registry";
import { emptyAttachment, emptyRoomCore, type RoomCore, type RoomHooks } from "./room-core";
import { handleRoomHttp, applyRoomName, sweepHttpStale } from "./room-http";
import { broadcast, broadcastRoom, send } from "./room-io";
import { refreshAttachmentSeat, requireJoined, seatedPlayers } from "./room-join";
import { recycleRoom, handleDisconnect } from "./room-lifecycle";
import { applyPersistedRoom, buildPersistedRoom, STORAGE_KEY } from "./room-persist";
import { handleWire, parseWireText } from "./room-wire";
import type { PersistedRoom, RoomSocket, SessionAttachment } from "./types";

export type { PlayerRecord, SessionAttachment, JoinResult, PersistedRoom } from "./types";

export class GameRoom extends DurableObject<Env> {
  private readonly room: RoomCore = emptyRoomCore();
  private readonly ready: Promise<void>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);

    const name = this.ctx.id.name;
    if (name) {
      const parsed = parseRoomId(name);
      if (parsed) {
        this.room.gameSlug = parsed.game;
        this.room.roomCode = parsed.code;
      }
    }

    // Snapshot reload marks every seat offline. Overlay hibernated sockets
    // after that await, still inside this gate, so a later guest join sees
    // the host's open socket. Scanning getWebSockets() before restore loses
    // the pass: restore() clears the map and writes connected: false.
    this.ready = this.ctx.blockConcurrencyWhile(async () => {
      await this.restore();
      this.attachHibernatedSockets();
      this.ensureAdapter();
    });

    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private hooks(): RoomHooks {
    return {
      persist: () => {
        void this.persist();
      },
      ensureAdapter: () => this.ensureAdapter(),
      recycle: () => {
        void recycleRoom(this.room, () => this.clearStorage());
      },
    };
  }

  /** Live sockets win over the persisted `connected: false` flag. */
  private attachHibernatedSockets(): void {
    const open = [...this.ctx.getWebSockets()].map((socket) => ({
      socket: socket as RoomSocket,
      attachment: socket.deserializeAttachment() as SessionAttachment | undefined,
    }));
    const newHostId = overlayLiveSockets(this.room.players, this.room.sessions, open);
    if (newHostId) this.room.hostId = newHostId;
  }

  private ensureAdapter(): void {
    if (this.room.adapter) return;
    if (this.room.gameSlug === "unknown") return;
    const factory = getGameAdapterFactory(this.room.gameSlug);
    if (!factory) return;
    this.room.adapter = factory(this.asHost());
  }

  private asHost(): RoomHost {
    const room = this.room;
    const self = this;
    return {
      get phase() {
        return room.phase;
      },
      setPhase(phase) {
        room.phase = phase;
      },
      get players() {
        return room.players;
      },
      get sessions() {
        return room.sessions;
      },
      get hostId() {
        return room.hostId;
      },
      set hostId(v) {
        room.hostId = v;
      },
      get gameSlug() {
        return room.gameSlug;
      },
      get roomCode() {
        return room.roomCode;
      },
      send: (ws, type, payload) => send(ws, type, payload),
      broadcast: (type, payload) => broadcast(room, type, payload),
      broadcastRoom: () => broadcastRoom(room),
      seatedPlayers: (opts) => seatedPlayers(room, opts),
      requireJoined: (ws) => requireJoined(room, ws),
      refreshAttachmentSeat: (id, seat) => refreshAttachmentSeat(room, id, seat),
      persist: () => self.persist(),
    };
  }

  private async restore(): Promise<void> {
    const snap = await this.ctx.storage.get<PersistedRoom>(STORAGE_KEY);
    applyPersistedRoom(this.room, snap);
    this.ensureAdapter();
    if (snap && snap.v === 1) this.room.adapter?.hydrate(snap.adapter);
  }

  async persist(): Promise<void> {
    const snap = buildPersistedRoom(this.room);
    if (!snap) return;
    await this.ctx.storage.put(STORAGE_KEY, snap);
  }

  private async clearStorage(): Promise<void> {
    await this.ctx.storage.delete(STORAGE_KEY);
  }

  async fetch(request: Request): Promise<Response> {
    await this.ready;
    const url = new URL(request.url);
    applyRoomName(this.room, url.pathname);
    this.ensureAdapter();
    if (!this.room.adapter) {
      return Response.json(
        { error: `Unknown game: ${this.room.gameSlug}` },
        { status: 404 },
      );
    }

    sweepHttpStale(this.room, this.hooks());

    const upgrade = request.headers.get("Upgrade");
    if (upgrade && upgrade.toLowerCase() === "websocket") {
      return this.acceptSocket();
    }

    if (/\/room\/[^/]+$/.test(url.pathname)) {
      return handleRoomHttp(this.room, request, url, this.hooks());
    }

    return new Response("Expected Upgrade: websocket", { status: 426 });
  }

  private acceptSocket(): Response {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    const empty = emptyAttachment();
    server.serializeAttachment(empty);
    this.room.sessions.set(server, { ...empty });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    await this.ready;
    this.ensureAdapter();
    sweepHttpStale(this.room, this.hooks());
    if (typeof message !== "string") {
      send(ws, "error", { message: "Expected JSON text frames" });
      return;
    }
    const parsed = parseWireText(message);
    if (!parsed.ok) {
      send(ws, "error", { message: parsed.message });
      return;
    }
    handleWire(this.room, ws, parsed.type, parsed.payload, this.hooks());
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    await this.ready;
    handleDisconnect(this.room, ws, this.hooks());
    try {
      ws.close(code, reason);
    } catch {
      /* already closed */
    }
  }

  async webSocketError(ws: WebSocket) {
    await this.ready;
    handleDisconnect(this.room, ws, this.hooks());
  }
}
