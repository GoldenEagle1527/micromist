/**
 * Mutable seat for one explosive-chess MCP connection.
 * Tools / apply / socket mutate this bag; the class in mcp-session.ts only forwards.
 */
import type { ExplosionEffect } from "./observe";

export const JOIN_TIMEOUT_MS = 10_000;
export const ACK_TIMEOUT_MS = 8_000;
export const PING_INTERVAL_MS = 20_000;

export type RoomSocket = {
  send(data: string): void;
  close(): void;
  onMessage(handler: (data: string) => void): void;
  onClose(handler: () => void): void;
};

export type DialRoom = (wsUrl: string) => Promise<RoomSocket>;

export type SeatMemory = {
  v: 1;
  origin: string;
  roomCode: string;
  playerId: string;
  name: string;
  configSent: boolean;
};

export type ToolBody = Record<string, unknown>;

export type YouView = {
  playerId: string;
  name: string;
  seat: string;
  role: string;
  kind: string;
  color: string | null;
};

export type LegalAction = { type: "move"; row: number; col: number };

export type Wire = { type?: string; payload?: unknown };

export type SessionOptions = {
  origin: string;
  dial: DialRoom;
  onSeat?: (memory: SeatMemory | null) => void;
};

export type McpSessionState = {
  origin: string;
  dial: DialRoom;
  onSeat: ((memory: SeatMemory | null) => void) | null;
  socket: RoomSocket | null;
  socketOpen: boolean;
  pingTimer: ReturnType<typeof setTimeout> | null;
  waiters: Set<() => void>;
  opChain: Promise<void>;
  memory: SeatMemory | null;
  playerId: string;
  playerName: string;
  roomCode: string;
  you: YouView | null;
  phase: string;
  reclaimed: boolean;
  joined: boolean;
  legalActions: LegalAction[];
  publicStateSnap: Record<string, unknown> | null;
  rules: ToolBody | null;
  pendingEvent: ToolBody | null;
  lastError: string | null;
  lastOpponentMove: LegalAction | null;
  effects: ExplosionEffect[];
  configSent: boolean;
  configAck: boolean;
  awaitingConfig: boolean;
  ourMoveAck: boolean;
  awaitingMove: boolean;
  sentRow: number;
  sentCol: number;
  observeAck: boolean;
  roomClosed: boolean;
};

export function createMcpSessionState(options: SessionOptions): McpSessionState {
  return {
    origin: options.origin,
    dial: options.dial,
    onSeat: options.onSeat ?? null,
    socket: null,
    socketOpen: false,
    pingTimer: null,
    waiters: new Set(),
    opChain: Promise.resolve(),
    memory: null,
    playerId: "",
    playerName: "Agent",
    roomCode: "",
    you: null,
    phase: "lobby",
    reclaimed: false,
    joined: false,
    legalActions: [],
    publicStateSnap: null,
    rules: null,
    pendingEvent: null,
    lastError: null,
    lastOpponentMove: null,
    effects: [],
    configSent: false,
    configAck: false,
    awaitingConfig: false,
    ourMoveAck: false,
    awaitingMove: false,
    sentRow: -1,
    sentCol: -1,
    observeAck: false,
    roomClosed: false,
  };
}

/** Seat saved across a Durable Object wake. Does not open the socket. */
export function restoreSeat(s: McpSessionState, saved: SeatMemory | null): void {
  if (!saved || saved.v !== 1 || !saved.roomCode || !saved.playerId) return;
  s.memory = saved;
  s.roomCode = saved.roomCode;
  s.playerId = saved.playerId;
  s.playerName = saved.name || "Agent";
  s.configSent = saved.configSent;
  if (saved.origin) s.origin = saved.origin;
}

export function persistSeat(s: McpSessionState): void {
  const memory: SeatMemory = {
    v: 1,
    origin: s.origin,
    roomCode: s.roomCode,
    playerId: s.playerId,
    name: s.playerName,
    configSent: s.configSent,
  };
  s.memory = memory;
  s.onSeat?.(memory);
}

export function resetMatchView(s: McpSessionState): void {
  s.you = null;
  s.phase = "lobby";
  s.reclaimed = false;
  s.legalActions = [];
  s.publicStateSnap = null;
  s.pendingEvent = null;
  s.lastError = null;
  s.lastOpponentMove = null;
  s.effects = [];
  s.joined = false;
  s.roomClosed = false;
  s.ourMoveAck = false;
  s.observeAck = false;
  s.configAck = false;
  s.awaitingConfig = false;
  s.awaitingMove = false;
}

export function waitFor(s: McpSessionState, pred: () => boolean, timeoutMs: number): Promise<boolean> {
  if (pred()) return Promise.resolve(true);
  return new Promise((resolve) => {
    let done = false;
    const finish = (value: boolean): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      s.waiters.delete(wake);
      resolve(value);
    };
    const wake = (): void => {
      if (pred()) finish(true);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    s.waiters.add(wake);
  });
}

export function notify(s: McpSessionState): void {
  for (const wake of [...s.waiters]) wake();
}

export function runExclusive<T>(s: McpSessionState, fn: () => Promise<T>): Promise<T> {
  const run = s.opChain.then(fn, fn);
  s.opChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
