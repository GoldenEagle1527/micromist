/**
 * Generic WebSocket room client: connect / reconnect / send / common events.
 * Games wrap this and add typed helpers (move, setConfig, …).
 */
import {
  parseRoomId,
  type Phase,
  type PlayerKind,
  type Role,
  type RoomPlayer,
  type Seat,
} from "../../shared/multiplayer";
import { gameStoreGet, gameStoreSet } from "../lib/game-store";
import { normalizeUserName, readUserName } from "../lib/user-name";

export type { Phase, PlayerKind, Role, RoomPlayer, Seat };

export type CommonHandlers = {
  onWelcome?: (payload: {
    playerId: string;
    seat: Seat;
    role: Role;
    kind?: PlayerKind;
    /** Room creator may set_config while still a spectator. */
    canConfig?: boolean;
  }) => void;
  onRoom?: (payload: {
    players: RoomPlayer[];
    config: Record<string, unknown>;
    phase: Phase;
    game?: string;
  }) => void;
  onError?: (payload: { message: string }) => void;
  onPeerLeft?: (payload: { playerId: string; seat?: Seat }) => void;
  onRoomClosed?: (payload: { reason?: string }) => void;
  onOpen?: () => void;
  onClose?: (ev: CloseEvent) => void;
  /** Any message type not handled above (game_start, state, …). */
  onMessage?: (type: string, payload: Record<string, unknown>) => void;
};

export function roomSocketUrl(roomId: string): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const canonical = parseRoomId(roomId)?.roomId;
  if (!canonical) {
    throw new Error("Room id must be game:code");
  }
  return `${protocol}//${window.location.host}/ws/${encodeURIComponent(canonical)}`;
}

export function roomHttpUrl(roomId: string, playerId?: string): string {
  const canonical = parseRoomId(roomId)?.roomId;
  if (!canonical) {
    throw new Error("Room id must be game:code");
  }
  const path = `${window.location.origin}/room/${encodeURIComponent(canonical)}`;
  if (!playerId) return path;
  return `${path}?playerId=${encodeURIComponent(playerId)}`;
}

const WS_OPEN_MS = 4000;
const PING_MS = 12000;
const PONG_MS = 8000;
const HTTP_POLL_MS = 1500;
const HTTP_RETRY_MS = 1500;

/**
 * Stable per-game player id in IndexedDB (`game` / `playerId`).
 * `storageKey` retained for call-site compat; ignored when `gameSlug` is passed
 * via the explosive wrapper — prefer getOrCreatePlayerIdForGame.
 */
export function getOrCreatePlayerIdForGame(gameSlug: string): string {
  try {
    const existing = gameStoreGet<string>(gameSlug, "playerId");
    if (typeof existing === "string" && existing.length > 0) return existing;
    const id = crypto.randomUUID();
    gameStoreSet(gameSlug, "playerId", id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/** @deprecated pass game slug via getOrCreatePlayerIdForGame */
export function getOrCreatePlayerId(storageKey: string): string {
  // Infer slug from legacy key micromist.<slug>.playerId
  const m = /^micromist\.([^.]+)\.playerId$/.exec(storageKey);
  const slug = m?.[1] ?? "_platform";
  return getOrCreatePlayerIdForGame(slug);
}

type JoinOpts = { playerId: string; name?: string; password?: string };

type HttpEnvelope = {
  resume?: boolean;
  messages?: { type?: string; payload?: unknown }[];
};

export class OnlineRoomClient {
  private ws: WebSocket | null = null;
  private handlers: CommonHandlers = {};
  private intentionalClose = false;
  private roomId: string | null = null;
  private generation = 0;
  private gameSlug: string;
  private joinOpts: JoinOpts | null = null;
  private useHttp = false;
  private openedOnce = false;
  private wsFails = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimer: ReturnType<typeof setTimeout> | null = null;
  private openTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private httpAbort: AbortController | null = null;
  private httpChain: Promise<void> = Promise.resolve();
  private droppingWs = false;
  private httpDown = false;

  constructor(gameSlug: string) {
    this.gameSlug = gameSlug;
  }

  get readyState(): number {
    if (this.useHttp && !this.intentionalClose) return WebSocket.OPEN;
    return this.ws?.readyState ?? WebSocket.CLOSED;
  }

  get currentRoomId(): string | null {
    return this.roomId;
  }

  get isOpen(): boolean {
    if (this.intentionalClose) return false;
    if (this.useHttp) return true;
    return this.ws?.readyState === WebSocket.OPEN;
  }

  /** Socket id must already be `game:code` for this client's game. */
  connect(codeOrRoomId: string, handlers: CommonHandlers): void {
    this.close();
    const parsed = parseRoomId(codeOrRoomId);
    if (!parsed || parsed.game !== this.gameSlug) return;
    this.roomId = parsed.roomId;
    this.handlers = handlers;
    this.wsFails = 0;
    this.openedOnce = false;
    this.useHttp = false;
    this.openSocket();
  }

  reconnect(): boolean {
    if (!this.roomId) return false;
    this.stopTimers();
    this.stopHttp();
    this.closeWs(4000, "reconnect");
    this.generation += 1;
    this.intentionalClose = false;
    this.wsFails = 0;
    this.openedOnce = false;
    this.useHttp = false;
    this.openSocket();
    return true;
  }

  private openSocket(): void {
    if (!this.roomId) return;
    this.intentionalClose = false;
    this.useHttp = false;
    this.droppingWs = false;
    const gen = ++this.generation;
    const ws = new WebSocket(roomSocketUrl(this.roomId));
    this.ws = ws;

    this.openTimer = setTimeout(() => {
      this.openTimer = null;
      if (this.generation !== gen || this.ws !== ws) return;
      if (ws.readyState === WebSocket.OPEN) return;
      try {
        ws.close(4000, "open timeout");
      } catch {
        /* ignore */
      }
    }, WS_OPEN_MS);

    ws.addEventListener("open", () => {
      if (this.generation !== gen || this.ws !== ws) return;
      if (this.openTimer) {
        clearTimeout(this.openTimer);
        this.openTimer = null;
      }
      this.openedOnce = true;
      this.wsFails = 0;
      this.startHeartbeat(gen, ws);
      this.handlers.onOpen?.();
    });

    ws.addEventListener("message", (event) => {
      if (this.generation !== gen || this.ws !== ws) return;
      if (typeof event.data !== "string") return;
      if (event.data === "pong") {
        this.clearPongWait();
        return;
      }
      if (event.data === "ping") return;
      this.dispatchRaw(event.data);
    });

    ws.addEventListener("close", (ev) => {
      if (this.ws === ws) this.ws = null;
      if (this.generation !== gen) return;
      this.stopHeartbeat();
      if (this.openTimer) {
        clearTimeout(this.openTimer);
        this.openTimer = null;
      }
      if (this.intentionalClose) {
        this.handlers.onClose?.(ev);
        return;
      }
      this.failWs(ev);
    });

    ws.addEventListener("error", () => {
      /* close follows */
    });
  }

  private failWs(ev?: CloseEvent): void {
    if (this.intentionalClose || this.useHttp || this.droppingWs) return;
    this.droppingWs = true;
    this.closeWs(4000, "retry");
    this.wsFails += 1;
    if (this.openedOnce) this.handlers.onClose?.(ev ?? httpCloseEvent());
    if (this.wsFails >= 2 || !this.openedOnce) {
      this.startHttp();
      return;
    }
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.intentionalClose || this.useHttp) return;
      this.openSocket();
    }, 800);
  }

  private startHeartbeat(gen: number, ws: WebSocket): void {
    this.stopHeartbeat();
    this.pingTimer = setInterval(() => {
      if (this.generation !== gen || this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
      try {
        ws.send("ping");
      } catch {
        this.failWs();
        return;
      }
      this.clearPongWait();
      this.pongTimer = setTimeout(() => {
        this.pongTimer = null;
        if (this.generation !== gen || this.ws !== ws) return;
        try {
          ws.close(4000, "pong timeout");
        } catch {
          this.failWs();
        }
      }, PONG_MS);
    }, PING_MS);
  }

  private clearPongWait(): void {
    if (!this.pongTimer) return;
    clearTimeout(this.pongTimer);
    this.pongTimer = null;
  }

  private stopHeartbeat(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.clearPongWait();
  }

  private startHttp(): void {
    if (this.intentionalClose || !this.roomId) return;
    this.stopHeartbeat();
    this.closeWs(4000, "http fallback");
    this.useHttp = true;
    this.generation += 1;
    this.httpAbort?.abort();
    this.httpAbort = new AbortController();
    this.httpChain = Promise.resolve();
    this.httpDown = false;
    this.handlers.onOpen?.();
    void this.pollLoop();
  }

  private async pollLoop(): Promise<void> {
    const abort = this.httpAbort;
    while (!this.intentionalClose && this.useHttp && abort && !abort.signal.aborted) {
      await this.enqueueHttp(() => this.pollOnce());
      if (this.intentionalClose || !this.useHttp || abort.signal.aborted) return;
      await sleep(HTTP_POLL_MS, abort.signal);
    }
  }

  private async pollOnce(): Promise<void> {
    if (!this.roomId || this.intentionalClose || !this.useHttp) return;
    const playerId = this.joinOpts?.playerId;
    if (!playerId) return;
    try {
      const res = await fetch(roomHttpUrl(this.roomId, playerId), {
        method: "GET",
        cache: "no-store",
        signal: this.httpAbort?.signal,
      });
      if (!res.ok) throw new Error(`http poll ${res.status}`);
      const body = (await res.json()) as HttpEnvelope;
      if (body.resume) {
        this.noteHttpUp();
        if (this.joinOpts) await this.postMessage("join", this.joinPayload(), false);
        return;
      }
      this.noteHttpUp();
      this.dispatchAll(body.messages);
    } catch {
      if (this.intentionalClose || this.httpAbort?.signal.aborted) return;
      this.httpDown = true;
      this.handlers.onClose?.(httpCloseEvent());
      await sleep(HTTP_RETRY_MS, this.httpAbort?.signal);
    }
  }

  private enqueueHttp(work: () => Promise<void>): Promise<void> {
    this.httpChain = this.httpChain.then(work, work);
    return this.httpChain;
  }

  send(type: string, payload: Record<string, unknown> = {}): boolean {
    if (this.useHttp && !this.intentionalClose) {
      void this.enqueueHttp(() => this.postMessage(type, payload, true));
      return true;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify({ type, payload }));
      return true;
    } catch {
      return false;
    }
  }

  private async postMessage(
    type: string,
    payload: Record<string, unknown>,
    allowResume: boolean,
  ): Promise<void> {
    if (!this.roomId || this.intentionalClose || !this.useHttp) return;
    const playerId =
      this.joinOpts?.playerId ||
      (typeof payload.playerId === "string" ? payload.playerId : "");
    try {
      const res = await fetch(roomHttpUrl(this.roomId, playerId || undefined), {
        method: "POST",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, payload }),
        signal: this.httpAbort?.signal,
      });
      if (!res.ok) throw new Error(`http post ${res.status}`);
      const body = (await res.json()) as HttpEnvelope;
      if (body.resume && allowResume && type !== "join") {
        this.noteHttpUp();
        if (this.joinOpts) await this.postMessage("join", this.joinPayload(), false);
        await this.postMessage(type, payload, false);
        return;
      }
      this.noteHttpUp();
      this.dispatchAll(body.messages);
    } catch {
      if (this.intentionalClose || this.httpAbort?.signal.aborted) return;
      this.httpDown = true;
      this.handlers.onClose?.(httpCloseEvent());
    }
  }

  join(opts: JoinOpts): boolean {
    const name = normalizeUserName(opts.name ?? "") ?? readUserName() ?? "Player";
    this.joinOpts = { playerId: opts.playerId, name, password: opts.password ?? "" };
    return this.sendJoin();
  }

  private joinPayload(): Record<string, unknown> {
    return {
      playerId: this.joinOpts?.playerId ?? "",
      name: this.joinOpts?.name,
      password: this.joinOpts?.password ?? "",
      game: this.gameSlug,
    };
  }

  private noteHttpUp(): void {
    if (!this.httpDown) return;
    this.httpDown = false;
    this.handlers.onOpen?.();
  }

  private sendJoin(): boolean {
    if (!this.joinOpts) return false;
    return this.send("join", this.joinPayload());
  }

  close(): void {
    this.intentionalClose = true;
    this.generation += 1;
    this.stopTimers();
    this.stopHttp();
    this.closeWs(1000, "client close");
  }

  private stopTimers(): void {
    this.stopHeartbeat();
    if (this.openTimer) {
      clearTimeout(this.openTimer);
      this.openTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private stopHttp(): void {
    this.useHttp = false;
    this.httpAbort?.abort();
    this.httpAbort = null;
    this.httpChain = Promise.resolve();
  }

  private closeWs(code: number, reason: string): void {
    const ws = this.ws;
    this.ws = null;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      try {
        ws.close(code, reason);
      } catch {
        /* ignore */
      }
    }
  }

  private dispatchAll(messages: HttpEnvelope["messages"]): void {
    if (!messages) return;
    for (const msg of messages) {
      if (!msg || typeof msg.type !== "string") continue;
      const payload =
        msg.payload && typeof msg.payload === "object"
          ? (msg.payload as Record<string, unknown>)
          : {};
      this.dispatch(msg.type, payload);
    }
  }

  private dispatchRaw(raw: string): void {
    let msg: { type?: string; payload?: unknown };
    try {
      msg = JSON.parse(raw) as { type?: string; payload?: unknown };
    } catch {
      return;
    }
    if (!msg.type) return;
    const payload = (
      msg.payload && typeof msg.payload === "object" ? msg.payload : {}
    ) as Record<string, unknown>;
    this.dispatch(msg.type, payload);
  }

  private dispatch(type: string, payload: Record<string, unknown>): void {
    switch (type) {
      case "welcome":
        this.handlers.onWelcome?.(payload as never);
        break;
      case "room":
        this.handlers.onRoom?.(payload as never);
        break;
      case "error":
        this.handlers.onError?.(payload as never);
        break;
      case "peer_left":
        this.handlers.onPeerLeft?.(payload as never);
        break;
      case "room_closed":
        this.handlers.onRoomClosed?.(payload as never);
        break;
      default:
        this.handlers.onMessage?.(type, payload);
        break;
    }
  }
}

function httpCloseEvent(): CloseEvent {
  return { code: 1006, reason: "http", wasClean: false } as CloseEvent;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}
