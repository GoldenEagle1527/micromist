import {
  asRules,
  clampCapturesToWin,
  DEFAULT_CAPTURES_TO_WIN,
  parseState,
  type GameState,
  type Player,
  type Rules,
} from "../../../shared/gomoku/engine";
import type { Seat } from "../../../shared/multiplayer";
import type { RoomHost, RoomSocket } from "../../multiplayer/adapter";
import type { SessionAttachment } from "../../multiplayer/types";

export type RoomConfig = {
  rules: Rules;
  capturesToWin: number;
};

export type Serialized = {
  state: GameState | null;
  config: RoomConfig;
  configFrozen: boolean;
  history: GameState[];
  undoFrom: string | null;
};

export type GomokuAdapterState = {
  host: RoomHost;
  state: GameState | null;
  config: RoomConfig;
  configFrozen: boolean;
  history: GameState[];
  undoFrom: string | null;
};

export function seatToPlayer(seat: Seat): Player | null {
  if (seat === "red") return 1;
  if (seat === "blue") return 2;
  return null;
}

export function defaultConfig(): RoomConfig {
  return { rules: "classic", capturesToWin: DEFAULT_CAPTURES_TO_WIN };
}

export function createAdapterState(host: RoomHost): GomokuAdapterState {
  return {
    host,
    state: null,
    config: defaultConfig(),
    configFrozen: false,
    history: [],
    undoFrom: null,
  };
}

export function publicConfig(s: GomokuAdapterState): Record<string, unknown> {
  return {
    size: s.state?.size ?? 15,
    rules: s.config.rules,
    capturesToWin: s.config.capturesToWin,
    undoRequest: s.undoFrom,
  };
}

export function resetMatch(s: GomokuAdapterState): void {
  s.state = null;
  s.history = [];
  s.undoFrom = null;
}

export function recycle(s: GomokuAdapterState): void {
  resetMatch(s);
  s.config = defaultConfig();
  s.configFrozen = false;
}

export function serialize(s: GomokuAdapterState): Serialized {
  return {
    state: s.state,
    config: s.config,
    configFrozen: s.configFrozen,
    history: s.history,
    undoFrom: s.undoFrom,
  };
}

export function hydrate(s: GomokuAdapterState, blob: unknown): void {
  resetMatch(s);
  s.config = defaultConfig();
  s.configFrozen = false;
  if (!blob || typeof blob !== "object") return;
  const data = blob as Partial<Serialized>;
  if (data.config && typeof data.config === "object") {
    s.config = {
      rules: asRules(data.config.rules),
      capturesToWin: clampCapturesToWin(data.config.capturesToWin),
    };
  }
  if (data.configFrozen === true) s.configFrozen = true;
  const parsed = parseState(data.state);
  if (parsed) s.state = parsed;
  if (Array.isArray(data.history)) {
    s.history = data.history
      .map((entry) => parseState(entry))
      .filter((entry): entry is GameState => entry != null);
  }
  if (typeof data.undoFrom === "string" && data.undoFrom.length > 0) {
    s.undoFrom = data.undoFrom;
  }
}

export function onSetConfig(
  s: GomokuAdapterState,
  ws: RoomSocket,
  _session: SessionAttachment,
  payload: Record<string, unknown>,
): boolean {
  if (s.configFrozen || s.host.phase !== "lobby" || s.state) {
    s.host.send(ws, "error", { message: "Config locked after the match starts" });
    return true;
  }
  s.config = {
    rules: asRules(payload.rules),
    capturesToWin: clampCapturesToWin(payload.capturesToWin),
  };
  s.configFrozen = true;
  s.host.broadcastRoom();
  void s.host.persist();
  return true;
}
