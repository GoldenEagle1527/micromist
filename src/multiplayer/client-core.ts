import type { Phase, PlayerKind, Role, RoomPlayer, Seat } from "../../shared/multiplayer";

export const WS_OPEN_MS = 4000;
export const PING_MS = 12000;
export const PONG_MS = 8000;
export const HTTP_POLL_MS = 1500;
export const HTTP_RETRY_MS = 1500;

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

export type JoinOpts = { playerId: string; name?: string; password?: string };

export type HttpEnvelope = {
  resume?: boolean;
  messages?: { type?: string; payload?: unknown }[];
};

/** Mutable transport bag. OnlineRoomClient holds one; modules take it instead of `this`. */
export type ClientCore = {
  ws: WebSocket | null;
  handlers: CommonHandlers;
  intentionalClose: boolean;
  roomId: string | null;
  generation: number;
  gameSlug: string;
  joinOpts: JoinOpts | null;
  useHttp: boolean;
  openedOnce: boolean;
  wsFails: number;
  pingTimer: ReturnType<typeof setInterval> | null;
  pongTimer: ReturnType<typeof setTimeout> | null;
  openTimer: ReturnType<typeof setTimeout> | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
  httpAbort: AbortController | null;
  httpChain: Promise<void>;
  droppingWs: boolean;
  httpDown: boolean;
};

export function joinPayload(c: ClientCore): Record<string, unknown> {
  return {
    playerId: c.joinOpts?.playerId ?? "",
    name: c.joinOpts?.name,
    password: c.joinOpts?.password ?? "",
    game: c.gameSlug,
  };
}

export function emptyClientCore(gameSlug: string): ClientCore {
  return {
    ws: null,
    handlers: {},
    intentionalClose: false,
    roomId: null,
    generation: 0,
    gameSlug,
    joinOpts: null,
    useHttp: false,
    openedOnce: false,
    wsFails: 0,
    pingTimer: null,
    pongTimer: null,
    openTimer: null,
    retryTimer: null,
    httpAbort: null,
    httpChain: Promise.resolve(),
    droppingWs: false,
    httpDown: false,
  };
}

export function httpCloseEvent(): CloseEvent {
  return { code: 1006, reason: "http", wasClean: false } as CloseEvent;
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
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
