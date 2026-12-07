/**
 * Room transport facade: connect / reconnect / send / common events.
 * WS, HTTP fallback, heartbeat, and dispatch live in client-*.ts.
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
import { emptyClientCore, type ClientCore, type CommonHandlers, type JoinOpts } from "./client-core";
import { stopHttp } from "./client-http";
import { join } from "./client-join";
import { getOrCreatePlayerId, getOrCreatePlayerIdForGame } from "./client-player-id";
import { sendMessage } from "./client-send";
import { roomHttpUrl, roomSocketUrl } from "./client-url";
import { closeWs, openSocket, stopTimers } from "./client-ws";

export type { Phase, PlayerKind, Role, RoomPlayer, Seat };
export type { CommonHandlers };
export { roomSocketUrl, roomHttpUrl, getOrCreatePlayerIdForGame, getOrCreatePlayerId };

export class OnlineRoomClient {
  private readonly c: ClientCore;

  constructor(gameSlug: string) {
    this.c = emptyClientCore(gameSlug);
  }

  get readyState(): number {
    if (this.c.useHttp && !this.c.intentionalClose) return WebSocket.OPEN;
    return this.c.ws?.readyState ?? WebSocket.CLOSED;
  }

  get currentRoomId(): string | null {
    return this.c.roomId;
  }

  get isOpen(): boolean {
    if (this.c.intentionalClose) return false;
    if (this.c.useHttp) return true;
    return this.c.ws?.readyState === WebSocket.OPEN;
  }

  /** Socket id must already be `game:code` for this client's game. */
  connect(codeOrRoomId: string, handlers: CommonHandlers): void {
    this.close();
    const parsed = parseRoomId(codeOrRoomId);
    if (!parsed || parsed.game !== this.c.gameSlug) return;
    this.c.roomId = parsed.roomId;
    this.c.handlers = handlers;
    this.c.wsFails = 0;
    this.c.openedOnce = false;
    this.c.useHttp = false;
    openSocket(this.c);
  }

  reconnect(): boolean {
    if (!this.c.roomId) return false;
    stopTimers(this.c);
    stopHttp(this.c);
    closeWs(this.c, 4000, "reconnect");
    this.c.generation += 1;
    this.c.intentionalClose = false;
    this.c.wsFails = 0;
    this.c.openedOnce = false;
    this.c.useHttp = false;
    openSocket(this.c);
    return true;
  }

  send(type: string, payload: Record<string, unknown> = {}): boolean {
    return sendMessage(this.c, type, payload);
  }

  join(opts: JoinOpts): boolean {
    return join(this.c, opts);
  }

  close(): void {
    this.c.intentionalClose = true;
    this.c.generation += 1;
    stopTimers(this.c);
    stopHttp(this.c);
    closeWs(this.c, 1000, "client close");
  }
}
