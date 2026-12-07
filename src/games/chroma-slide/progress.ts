/** Unfinished chroma-slide board persist (IndexedDB via local-persist). */
import type { ShellAction } from "../../platform/play";
import { clearLocalProgress, loadLocalProgress, saveLocalProgress } from "../local-persist";
import {
  EMPTY,
  PRESETS,
  isWon,
  normalizePresetId,
  type PresetId,
  type PuzzleState,
} from "./engine";
import type { ChromaDict } from "./i18n";

export const SLUG = "chroma-slide";

export type ChromaPersist = {
  screen: "playing";
  preset: PresetId;
  puzzle: PuzzleState;
  startedAt: number | null;
};

function parsePuzzle(raw: unknown, preset: PresetId): PuzzleState | null {
  if (raw == null || typeof raw !== "object") return null;
  const pz = raw as Partial<PuzzleState>;
  const expect = PRESETS[preset];
  if (
    !Array.isArray(pz.board) ||
    pz.size !== expect.size ||
    pz.colorCount !== expect.colorCount ||
    pz.board.length !== expect.size * expect.size
  ) {
    return null;
  }
  const board: number[] = [];
  for (const cell of pz.board) {
    if (typeof cell !== "number" || !Number.isInteger(cell)) return null;
    if (cell !== EMPTY && (cell < 0 || cell >= expect.colorCount)) return null;
    board.push(cell);
  }
  if (typeof pz.emptyIndex !== "number" || !Number.isInteger(pz.emptyIndex)) return null;
  if (pz.emptyIndex < 0 || pz.emptyIndex >= board.length) return null;
  if (board[pz.emptyIndex] !== EMPTY) return null;
  if (typeof pz.steps !== "number" || !Number.isFinite(pz.steps) || pz.steps < 0) return null;
  return {
    preset,
    size: expect.size,
    colorCount: expect.colorCount,
    board,
    emptyIndex: pz.emptyIndex,
    steps: Math.floor(pz.steps),
  };
}

export function loadUnfinishedProgress(): ChromaPersist | null {
  const data = loadLocalProgress<ChromaPersist>(SLUG);
  if (!data || data.screen !== "playing" || !data.puzzle) return null;
  const preset = normalizePresetId(data.preset) ?? normalizePresetId(data.puzzle.preset);
  if (!preset) return null;
  const puzzle = parsePuzzle(data.puzzle, preset);
  if (!puzzle) return null;
  if (isWon(puzzle)) {
    clearLocalProgress(SLUG);
    return null;
  }
  return {
    screen: "playing",
    preset,
    puzzle,
    startedAt: typeof data.startedAt === "number" ? data.startedAt : null,
  };
}

export function saveUnfinishedProgress(data: ChromaPersist): void {
  if (isWon(data.puzzle)) {
    clearLocalProgress(SLUG);
    return;
  }
  saveLocalProgress<ChromaPersist>(SLUG, data);
}

export function clearUnfinishedProgress(): void {
  clearLocalProgress(SLUG);
}

export function menuActions(ch: ChromaDict): ShellAction[] {
  const saved = loadUnfinishedProgress();
  if (!saved) return [{ id: "start", label: ch.start, kind: "primary" }];
  return [
    {
      id: "new-game",
      label: ch.newGame,
      kind: "ghost",
      confirm: {
        title: ch.confirmNewTitle,
        body: ch.confirmNewBody,
        ok: ch.confirmOk,
        cancel: ch.confirmCancel,
      },
    },
    { id: "resume", label: ch.continueGame, kind: "primary" },
  ];
}
