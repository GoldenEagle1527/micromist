import { createAI, type AiDifficulty } from "./ai";
import { createBoardRenderer } from "./boardRenderer";
import {
  COLOR_BLUE,
  COLOR_RED,
  WIN_MODE_ANNIHILATION,
  createGame,
  type GameInstance,
  type MoveResult,
  type PlayerColor,
  type WinMode,
} from "./engine";
import { dict } from "./play-chrome";
import {
  clearMoveLock,
  destroyBoard,
  hookBoard,
  markLast,
  matchExplosionDelay,
  playFrames,
} from "./play-board";
import { connectToRoom, disconnectOnline } from "./play-room";
import {
  asOpponent,
  emit,
  queryRoomId,
  type ExplosivePlayState,
} from "./play-state";
import { winnerLabel } from "./labels";
import { clearLocalProgress } from "../local-persist";
import {
  SOLO_PROGRESS_SLUG,
  clampExplosionDelay,
  loadSoloPersist,
  persistSoloProgress,
  saveSettings,
  type OpponentMode,
} from "./settings";

export function resetMatchHud(s: ExplosivePlayState): void {
  s.gameOver = false;
  s.winner = null;
  s.winReason = "";
  s.turn = COLOR_RED;
  s.counts = { red: 0, blue: 0 };
}

export function syncHud(s: ExplosivePlayState, game: GameInstance): void {
  s.turn = game.currentTurn;
  s.counts = game.getCellCounts();
  s.gameOver = game.gameOver;
  s.winner = game.winner;
  s.winReason = game.winReason;
}

export function updateTip(s: ExplosivePlayState, game: GameInstance, mode: OpponentMode): void {
  const ex = dict(s.ctx.locale);
  if (game.gameOver) {
    s.tip = `${winnerLabel(game.winner, ex)}${game.winReason ? ` · ${game.winReason}` : ""}`;
    return;
  }
  if (mode === "ai") {
    s.tip = game.currentTurn === s.playerColor ? ex.tipYourTurn : ex.tipAiTurn;
  } else if (mode === "online") {
    s.tip =
      s.myColor == null ? ex.youAreSpectator : game.currentTurn === s.myColor ? ex.tipYourTurn : ex.tipOppTurn;
  } else {
    s.tip = game.currentTurn === COLOR_RED ? ex.redToMove : ex.blueToMove;
  }
}

export async function afterMove(s: ExplosivePlayState, result: MoveResult): Promise<void> {
  const game = s.game;
  const renderer = s.renderer;
  const mode = s.settings.opponent;
  if (!game || !renderer) return;
  if (matchExplosionDelay(s) > 0 && result.animationFrames.length > 0) {
    s.busy = true;
    await playFrames(s, result.animationFrames, renderer);
  } else {
    s.boardMarks.flash = null;
    renderer.render();
  }
  syncHud(s, game);
  updateTip(s, game, mode);
  if (mode !== "online") {
    if (result.gameOver || game.gameOver) clearLocalProgress(SOLO_PROGRESS_SLUG);
    else persistSoloProgress(s.settings, game, s.localSession);
  }
  if (result.gameOver) {
    s.busy = false;
    emit(s);
    return;
  }
  if (mode === "ai" && game.currentTurn === s.aiColor) await runAiMove(s);
  else s.busy = false;
  emit(s);
}

export async function runAiMove(s: ExplosivePlayState): Promise<void> {
  const game = s.game;
  const renderer = s.renderer;
  const ai = s.ai;
  if (!game || !renderer || !ai || game.gameOver) {
    s.busy = false;
    emit(s);
    return;
  }
  s.busy = true;
  s.tip = dict(s.ctx.locale).tipAiTurn;
  emit(s);
  const move = await ai.getMove();
  if (!move || !s.game || s.game.gameOver) {
    s.busy = false;
    emit(s);
    return;
  }
  const result = game.makeMove(move.row, move.col, s.aiColor);
  if (!result) {
    s.busy = false;
    emit(s);
    return;
  }
  markLast(s, move.row, move.col);
  await afterMove(s, result);
}

export function mountLocalBoard(s: ExplosivePlayState): void {
  const host = s.host;
  if (!host || s.settings.opponent === "online") {
    if (s.settings.opponent === "online") clearLocalProgress(SOLO_PROGRESS_SLUG);
    return;
  }
  destroyBoard(s);
  saveSettings(s.settings);
  const winParam = s.settings.winMode === WIN_MODE_ANNIHILATION ? undefined : s.settings.winParam;
  const game = createGame({
    boardSize: s.settings.boardSize,
    winMode: s.settings.winMode,
    winParam,
  });
  s.game = game;
  const restore = s.pendingRestore;
  s.pendingRestore = null;
  if (restore && !restore.fullState.gameOver) game.loadFullState(restore.fullState);
  if (s.settings.opponent === "ai") {
    const playerColor: PlayerColor = s.settings.redOwner === "player" ? COLOR_RED : COLOR_BLUE;
    s.playerColor = playerColor;
    s.aiColor = playerColor === COLOR_RED ? COLOR_BLUE : COLOR_RED;
    s.ai = createAI(s.settings.difficulty, s.aiColor, game);
  } else {
    s.playerColor = COLOR_RED;
    s.aiColor = COLOR_BLUE;
  }
  const renderer = createBoardRenderer(host, game, s.boardMarks);
  s.renderer = renderer;
  renderer.resize();
  hookBoard(s);
  syncHud(s, game);
  updateTip(s, game, s.settings.opponent);
  s.busy = false;
  s.animating = false;
  if (!restore) {
    s.gameOver = false;
    s.winner = null;
    s.winReason = "";
  }
  persistSoloProgress(s.settings, game, s.localSession);
  if (s.settings.opponent === "ai" && game.currentTurn === s.aiColor) {
    queueMicrotask(() => void runAiMove(s));
  }
}

export function persistLocal(s: ExplosivePlayState): void {
  if (s.settings.opponent === "online" || !s.game) return;
  persistSoloProgress(s.settings, s.game, s.localSession);
  s.pendingRestore = loadSoloPersist("");
}

export function startLocalGame(s: ExplosivePlayState): void {
  clearLocalProgress(SOLO_PROGRESS_SLUG);
  s.pendingRestore = null;
  saveSettings(s.settings);
  disconnectOnline(s);
  s.ctx.setSearch(new URLSearchParams(), { replace: true });
  s.phase = "play";
  s.localSession += 1;
  s.matchEpoch += 1;
  emit(s);
  queueMicrotask(() => {
    mountLocalBoard(s);
    emit(s);
  });
}

export function resumeLocal(s: ExplosivePlayState): void {
  const saved = s.pendingRestore ?? loadSoloPersist("");
  if (!saved) {
    emit(s);
    return;
  }
  s.pendingRestore = saved;
  s.settings = {
    ...s.settings,
    ...saved.settings,
    opponent: saved.settings.opponent,
    explosionDelayMs: clampExplosionDelay(
      saved.settings.explosionDelayMs ?? s.settings.explosionDelayMs,
    ),
  };
  s.localSession = saved.localSession ?? 0;
  saveSettings(s.settings);
  disconnectOnline(s);
  s.ctx.setSearch(new URLSearchParams(), { replace: true });
  s.phase = "play";
  emit(s);
  queueMicrotask(() => {
    mountLocalBoard(s);
    emit(s);
  });
}

export function restartLocal(s: ExplosivePlayState): void {
  clearLocalProgress(SOLO_PROGRESS_SLUG);
  s.pendingRestore = null;
  s.localSession += 1;
  s.matchEpoch += 1;
  mountLocalBoard(s);
  emit(s);
}

export function backToSetup(s: ExplosivePlayState): void {
  if (s.settings.opponent === "online") {
    if (s.onlinePhase === "playing" || s.onlinePhase === "over" || s.onlinePhase === "reconnecting") {
      disconnectOnline(s);
      s.ctx.setSearch(new URLSearchParams(), { replace: true });
      s.roomCode = "";
    }
  } else {
    persistLocal(s);
  }
  destroyBoard(s);
  s.phase = "menu";
  clearMoveLock(s);
  s.gameOver = false;
  s.tip = dict(s.ctx.locale).tipClick;
  emit(s);
}

export function setPlayParam(s: ExplosivePlayState, id: string, value: string | number): void {
  if (id === "joinCode") {
    s.joinCode = String(value);
    emit(s);
    return;
  }
  if (s.onlineConfig && s.onlinePhase !== "idle") return;
  const next = { ...s.settings };
  if (id === "mode") {
    const opponent = asOpponent(String(value));
    if (opponent !== "online" && s.settings.opponent === "online") {
      disconnectOnline(s);
      s.ctx.setSearch(new URLSearchParams(), { replace: true });
      s.roomCode = "";
      s.shareLink = "";
    }
    next.opponent = opponent;
  }
  if (id === "boardSize") next.boardSize = Number(value) as 9 | 11 | 13;
  if (id === "winMode") next.winMode = String(value) as WinMode;
  if (id === "winParam") next.winParam = Math.max(1, Number(value) || 1);
  if (id === "difficulty") next.difficulty = String(value) as AiDifficulty;
  if (id === "redOwner") next.redOwner = value === "ai" ? "ai" : "player";
  if (id === "hostColor") next.hostColor = value === "blue" ? "blue" : "red";
  if (id === "explosionDelayMs") next.explosionDelayMs = clampExplosionDelay(value);
  s.settings = next;
  emit(s);
}

export function hydrate(s: ExplosivePlayState): void {
  const roomFromQuery = queryRoomId(s);
  if (roomFromQuery) {
    clearLocalProgress(SOLO_PROGRESS_SLUG);
    s.pendingRestore = null;
    s.settings = { ...s.settings, opponent: "online" };
    connectToRoom(s, roomFromQuery);
  } else if (s.pendingRestore) {
    s.settings = {
      ...s.settings,
      ...s.pendingRestore.settings,
      opponent: s.pendingRestore.settings.opponent,
      explosionDelayMs: clampExplosionDelay(
        s.pendingRestore.settings.explosionDelayMs ?? s.settings.explosionDelayMs,
      ),
    };
    s.localSession = s.pendingRestore.localSession ?? 0;
  }
}
