import { clampExplosionDelay } from "../../../shared/explosive-chess/config";
import {
  COLOR_BLUE,
  COLOR_RED,
  WIN_MODE_ANNIHILATION,
  WIN_MODE_AREA,
  WIN_MODE_STEPS,
  createGame,
  type FullState,
  type GameInstance,
  type PlayerColor,
  type WinMode,
} from "../../../shared/explosive-chess/engine";
import {
  readExplosionEffects,
  type ExplosionEffect,
} from "../../../shared/explosive-chess/observe";
import type { Seat } from "../../../shared/multiplayer";
import type { RoomHost, RoomSocket } from "../../multiplayer/adapter";
import type { SessionAttachment } from "../../multiplayer/types";

export type HostColor = "red" | "blue";

export type RoomConfig = {
  boardSize: number;
  winMode: WinMode;
  winParam: number;
  hostColor: HostColor;
  explosionDelayMs: number;
};

export type Serialized = {
  config: RoomConfig;
  fullState: FullState | null;
  configFrozen?: boolean;
  /** Explosions from the placement that produced `fullState`. */
  effects?: ExplosionEffect[];
};

export const DEFAULT_CONFIG: RoomConfig = {
  boardSize: 9,
  winMode: WIN_MODE_ANNIHILATION,
  winParam: 50,
  hostColor: "red",
  explosionDelayMs: 0,
};

export type ExplosiveAdapterState = {
  host: RoomHost;
  config: RoomConfig;
  game: GameInstance | null;
  configFrozen: boolean;
  lastEffects: ExplosionEffect[];
};

export function seatToColor(seat: Seat): PlayerColor | null {
  if (seat === "red") return COLOR_RED;
  if (seat === "blue") return COLOR_BLUE;
  return null;
}

function isWinMode(value: unknown): value is WinMode {
  return value === WIN_MODE_ANNIHILATION || value === WIN_MODE_STEPS || value === WIN_MODE_AREA;
}

export function createAdapterState(host: RoomHost): ExplosiveAdapterState {
  return {
    host,
    config: { ...DEFAULT_CONFIG },
    game: null,
    configFrozen: false,
    lastEffects: [],
  };
}

export function publicConfig(s: ExplosiveAdapterState): Record<string, unknown> {
  return {
    boardSize: s.config.boardSize,
    winMode: s.config.winMode,
    winParam: s.config.winParam,
    hostColor: s.config.hostColor,
    explosionDelayMs: s.config.explosionDelayMs,
  };
}

export function recycle(s: ExplosiveAdapterState): void {
  s.game = null;
  s.lastEffects = [];
  s.config = { ...DEFAULT_CONFIG };
  s.configFrozen = false;
}

export function serialize(s: ExplosiveAdapterState): Serialized {
  return {
    config: s.config,
    fullState: s.game ? s.game.getFullState() : null,
    configFrozen: s.configFrozen,
    effects: s.lastEffects,
  };
}

export function hydrate(s: ExplosiveAdapterState, blob: unknown): void {
  if (!blob || typeof blob !== "object") {
    s.config = { ...DEFAULT_CONFIG };
    s.game = null;
    return;
  }
  const data = blob as Partial<Serialized>;
  if (data.config && typeof data.config === "object") {
    s.config = { ...DEFAULT_CONFIG, ...data.config };
    s.config.explosionDelayMs = clampExplosionDelay(s.config.explosionDelayMs);
  }
  s.configFrozen = Boolean(data.configFrozen);
  if (data.fullState && typeof data.fullState === "object") {
    const winParam = s.config.winMode === WIN_MODE_ANNIHILATION ? undefined : s.config.winParam;
    s.game = createGame({
      boardSize: s.config.boardSize,
      winMode: s.config.winMode,
      winParam,
    });
    s.game.loadFullState(data.fullState as FullState);
    s.lastEffects = readExplosionEffects(data.effects);
  } else {
    s.game = null;
    s.lastEffects = [];
  }
}

export function onSetConfig(
  s: ExplosiveAdapterState,
  ws: RoomSocket,
  _session: SessionAttachment,
  payload: Record<string, unknown>,
): boolean {
  if (s.configFrozen) {
    s.host.send(ws, "error", { message: "Config locked after room create" });
    return true;
  }
  const next = { ...s.config };
  if (typeof payload.boardSize === "number" && [9, 11, 13].includes(payload.boardSize)) {
    next.boardSize = payload.boardSize;
  }
  if (isWinMode(payload.winMode)) next.winMode = payload.winMode;
  if (typeof payload.winParam === "number" && payload.winParam >= 1) {
    next.winParam = Math.floor(payload.winParam);
  }
  if (payload.hostColor === "red" || payload.hostColor === "blue") {
    next.hostColor = payload.hostColor;
  }
  if (payload.explosionDelayMs !== undefined) {
    next.explosionDelayMs = clampExplosionDelay(payload.explosionDelayMs);
  }
  s.config = next;
  // Seats are claimed explicitly. hostColor is a preference, not an assignment.
  s.configFrozen = true;
  s.host.broadcastRoom();
  void s.host.persist();
  return true;
}
