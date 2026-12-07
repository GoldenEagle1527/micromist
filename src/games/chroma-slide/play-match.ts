import { clickMove, isLegalClick, isWon, newPuzzle, normalizePresetId } from "./engine";
import { dict } from "./play-chrome";
import type { ChromaPlayState } from "./play-state";
import {
  clearUnfinishedProgress,
  loadUnfinishedProgress,
  saveUnfinishedProgress,
} from "./progress";
import { loadScores, recordWin } from "./scores";

export function emit(s: ChromaPlayState): void {
  maybeRecordWin(s);
  s.grid?.resize();
  s.listeners.forEach((fn) => fn());
}

export function solving(s: ChromaPlayState): boolean {
  const puzzle = s.puzzle;
  if (!puzzle) return false;
  if (s.roomCode) {
    return s.you?.seat === "player" && s.roomPhase === "playing" && s.pub?.won !== true;
  }
  return !isWon(puzzle) && !s.dialog;
}

export function clickCell(s: ChromaPlayState, index: number): void {
  if (s.roomCode) {
    const puzzle = s.puzzle;
    if (!s.roomClient || !puzzle) return;
    const onlineSolving =
      s.you?.seat === "player" && s.roomPhase === "playing" && s.pub?.won !== true;
    if (!onlineSolving || !isLegalClick(puzzle, index)) return;
    s.roomClient.send("move", { row: Math.floor(index / puzzle.size), col: index % puzzle.size });
    return;
  }
  if (!s.puzzle || isWon(s.puzzle) || s.dialog) return;
  const next = clickMove(s.puzzle, index);
  if (next !== s.puzzle) {
    s.puzzle = next;
    s.hoverIndex = null;
    persist(s);
    emit(s);
  }
}

function maybeRecordWin(s: ChromaPlayState): void {
  if (s.roomCode || !s.puzzle || !isWon(s.puzzle) || s.recordedWin) return;
  s.recordedWin = true;
  const at = Date.now();
  const durationMs = s.startedAt != null && at >= s.startedAt ? at - s.startedAt : undefined;
  const { scores, isNewBest } = recordWin({
    steps: s.puzzle.steps,
    preset: s.puzzle.preset,
    at,
    ...(durationMs != null ? { durationMs } : {}),
  });
  s.scores = scores;
  clearUnfinishedProgress();
  const ch = dict(s.ctx.locale);
  s.dialog = {
    id: "win",
    title: ch.winModalTitle,
    body: `${ch.winMessage(s.puzzle.steps)}${isNewBest ? ` · ${ch.newBestBadge}` : ""}`,
    ok: ch.playAgain,
    cancel: ch.confirmCancel,
    actionId: "play-again",
  };
}

export function startLocal(s: ChromaPlayState): void {
  s.puzzle = newPuzzle(s.preset);
  s.hoverIndex = null;
  s.dialog = undefined;
  s.startedAt = Date.now();
  s.recordedWin = false;
  s.matchEpoch += 1;
  s.phase = "play";
  persist(s);
  emit(s);
}

export function resumeLocal(s: ChromaPlayState): void {
  const data = loadUnfinishedProgress();
  if (!data) {
    emit(s);
    return;
  }
  s.preset = data.preset;
  s.puzzle = data.puzzle;
  s.hoverIndex = null;
  s.dialog = undefined;
  s.startedAt = data.startedAt;
  s.recordedWin = false;
  s.phase = "play";
  emit(s);
}

export function reshuffle(s: ChromaPlayState): void {
  if (!s.puzzle) return;
  s.puzzle = newPuzzle(s.puzzle.preset);
  s.hoverIndex = null;
  s.dialog = undefined;
  s.startedAt = Date.now();
  s.recordedWin = false;
  s.matchEpoch += 1;
  persist(s);
  emit(s);
}

export function goMenu(s: ChromaPlayState, clearProgress: boolean): void {
  if (!clearProgress) persist(s);
  s.phase = "menu";
  s.puzzle = null;
  s.hoverIndex = null;
  s.dialog = undefined;
  s.startedAt = null;
  s.recordedWin = false;
  s.scores = loadScores();
  if (clearProgress) clearUnfinishedProgress();
  emit(s);
}

export function setPreset(s: ChromaPlayState, value: string): void {
  const next = normalizePresetId(value);
  if (next) s.preset = next;
  emit(s);
}

export function hydrate(s: ChromaPlayState): void {
  const data = loadUnfinishedProgress();
  if (data) s.preset = data.preset;
}

export function persist(s: ChromaPlayState): void {
  if (s.roomCode || s.phase !== "play" || !s.puzzle) return;
  saveUnfinishedProgress({
    screen: "playing",
    preset: s.preset,
    puzzle: s.puzzle,
    startedAt: s.startedAt,
  });
}
