import {
  PRESETS,
  normalizePresetId,
  type PresetId,
  type PuzzleState,
} from "../../../shared/chroma-slide/engine";
import type { RoomHost, RoomSocket } from "../../multiplayer/adapter";
import type { SessionAttachment } from "../../multiplayer/types";

export type RoomConfig = {
  preset: PresetId;
  /** Present once the puzzle has been dealt, including an explicit set_config seed. */
  seed: number | null;
};

export type Serialized = {
  config: RoomConfig;
  configFrozen?: boolean;
  puzzle: PuzzleState | null;
};

export const DEFAULT_PRESET: PresetId = "easy";

export type ChromaAdapterState = {
  host: RoomHost;
  config: RoomConfig;
  configFrozen: boolean;
  puzzle: PuzzleState | null;
};

export function createAdapterState(host: RoomHost): ChromaAdapterState {
  return {
    host,
    config: { preset: DEFAULT_PRESET, seed: null },
    configFrozen: false,
    puzzle: null,
  };
}

export function publicConfig(s: ChromaAdapterState): Record<string, unknown> {
  return {
    preset: s.config.preset,
    size: PRESETS[s.config.preset].size,
    colorCount: PRESETS[s.config.preset].colorCount,
    squareSide: PRESETS[s.config.preset].squareSide,
    seed: s.config.seed,
  };
}

export function recycle(s: ChromaAdapterState): void {
  s.puzzle = null;
  s.config = { preset: DEFAULT_PRESET, seed: null };
  s.configFrozen = false;
}

export function serialize(s: ChromaAdapterState): Serialized {
  return {
    config: s.config,
    configFrozen: s.configFrozen,
    puzzle: s.puzzle,
  };
}

export function hydrate(s: ChromaAdapterState, blob: unknown): void {
  s.puzzle = null;
  s.config = { preset: DEFAULT_PRESET, seed: null };
  s.configFrozen = false;
  if (!blob || typeof blob !== "object") return;
  const data = blob as Partial<Serialized>;
  if (data.config && typeof data.config === "object") {
    const preset = normalizePresetId(data.config.preset) ?? DEFAULT_PRESET;
    const seed =
      typeof data.config.seed === "number" && Number.isInteger(data.config.seed) && data.config.seed >= 0
        ? data.config.seed >>> 0
        : null;
    s.config = { preset, seed };
  }
  s.configFrozen = Boolean(data.configFrozen);
  const restored = readPuzzle(data.puzzle);
  if (restored) s.puzzle = restored;
}

export function onSetConfig(
  s: ChromaAdapterState,
  ws: RoomSocket,
  _session: SessionAttachment,
  payload: Record<string, unknown>,
): boolean {
  if (s.configFrozen || s.host.phase !== "lobby" || s.puzzle) {
    s.host.send(ws, "error", { message: "Config locked after room create" });
    return true;
  }
  const next: RoomConfig = { ...s.config };
  if (payload.preset != null) {
    const preset = normalizePresetId(payload.preset);
    if (!preset) {
      s.host.send(ws, "error", { message: "preset must be easy, normal, or hard" });
      return true;
    }
    next.preset = preset;
  }
  if (payload.seed != null) {
    if (typeof payload.seed !== "number" || !Number.isInteger(payload.seed) || payload.seed < 0) {
      s.host.send(ws, "error", { message: "seed must be a non-negative integer" });
      return true;
    }
    next.seed = payload.seed >>> 0;
  }
  s.config = next;
  s.configFrozen = true;
  s.host.broadcastRoom();
  void s.host.persist();
  return true;
}

export function freshSeed(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0]! >>> 0;
}

function readPuzzle(value: unknown): PuzzleState | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Partial<PuzzleState>;
  const preset = normalizePresetId(data.preset);
  if (!preset) return null;
  const spec = PRESETS[preset];
  if (!Array.isArray(data.board) || data.board.length !== spec.size * spec.size) return null;
  if (typeof data.emptyIndex !== "number" || !Number.isInteger(data.emptyIndex)) return null;
  if (data.emptyIndex < 0 || data.emptyIndex >= data.board.length) return null;
  if (typeof data.steps !== "number" || !Number.isInteger(data.steps) || data.steps < 0) return null;
  const board = data.board.map((cell) => (typeof cell === "number" ? cell : Number.NaN));
  if (board.some((cell) => !Number.isInteger(cell))) return null;
  return {
    preset,
    size: spec.size,
    colorCount: spec.colorCount,
    board,
    emptyIndex: data.emptyIndex,
    steps: data.steps,
  };
}
