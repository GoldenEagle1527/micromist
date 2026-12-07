import { maxTile, move, newGame, type Dir } from "./engine";
import { dict } from "./play-chrome";
import type { Game2048PlayState } from "./play-state";
import {
  clearUnfinishedProgress,
  loadUnfinishedProgress,
  saveUnfinishedProgress,
} from "./progress";
import { liveBestFromScore, loadScores, recordRun } from "./scores";

export function emit(s: Game2048PlayState): void {
  maybeRecordOver(s);
  s.grid?.resize();
  s.listeners.forEach((fn) => fn());
}

export function playing(s: Game2048PlayState): boolean {
  return s.phase === "play" && s.state != null && !s.state.over && !s.dialog;
}

export function tryMove(s: Game2048PlayState, dir: Dir): void {
  if (!playing(s) || !s.state) return;
  const result = move(s.state, dir);
  if (!result.moved) return;
  const wasWon = s.state.won;
  s.state = result.state;
  s.merged = new Set(result.merged);
  s.spawnIndex = result.spawnIndex;
  s.scores = liveBestFromScore(s.scores, s.state.score, s.state.board, Date.now());
  if (s.state.won && !wasWon && !s.wonDialogShown) {
    s.wonDialogShown = true;
    const ch = dict(s.ctx.locale);
    s.dialog = {
      id: "win",
      title: ch.winModalTitle,
      body: ch.winMessage(s.state.score),
      ok: ch.playAgain,
      cancel: ch.continuePlay,
      actionId: "play-again",
    };
  }
  persist(s);
  emit(s);
}

function maybeRecordOver(s: Game2048PlayState): void {
  if (!s.state || s.recordedOver || !s.state.over) return;
  s.recordedOver = true;
  const at = Date.now();
  const durationMs = s.startedAt != null && at >= s.startedAt ? at - s.startedAt : undefined;
  const { scores, isNewBest } = recordRun({
    score: s.state.score,
    maxTile: maxTile(s.state.board),
    at,
    ...(durationMs != null ? { durationMs } : {}),
    ...(s.state.won ? { won: true } : {}),
  });
  s.scores = scores;
  clearUnfinishedProgress();
  const ch = dict(s.ctx.locale);
  s.dialog = {
    id: "over",
    title: ch.overModalTitle,
    body: `${ch.overMessage(s.state.score)}${isNewBest ? ` · ${ch.newBestBadge}` : ""}`,
    ok: ch.playAgain,
    cancel: ch.confirmCancel,
    actionId: "play-again",
  };
}

export function startLocal(s: Game2048PlayState): void {
  s.state = newGame();
  s.merged = new Set();
  s.spawnIndex = null;
  s.dialog = undefined;
  s.wonDialogShown = false;
  s.recordedOver = false;
  s.startedAt = Date.now();
  s.matchEpoch += 1;
  s.phase = "play";
  persist(s);
  emit(s);
}

export function resumeLocal(s: Game2048PlayState): void {
  const data = loadUnfinishedProgress();
  if (!data) {
    emit(s);
    return;
  }
  s.state = data.state;
  s.merged = new Set();
  s.spawnIndex = null;
  s.dialog = undefined;
  s.wonDialogShown = data.wonDialogShown;
  s.recordedOver = false;
  s.startedAt = data.startedAt;
  s.phase = "play";
  emit(s);
}

export function goMenu(s: Game2048PlayState, clearProgress: boolean): void {
  if (!clearProgress) persist(s);
  s.phase = "menu";
  s.state = null;
  s.merged = new Set();
  s.spawnIndex = null;
  s.dialog = undefined;
  s.wonDialogShown = false;
  s.recordedOver = false;
  s.startedAt = null;
  s.scores = loadScores();
  if (clearProgress) clearUnfinishedProgress();
  emit(s);
}

export function hydrate(_s: Game2048PlayState): void {
  loadUnfinishedProgress();
}

export function persist(s: Game2048PlayState): void {
  if (s.phase !== "play" || !s.state) return;
  saveUnfinishedProgress({
    screen: "playing",
    state: s.state,
    wonDialogShown: s.wonDialogShown,
    startedAt: s.startedAt,
  });
}
