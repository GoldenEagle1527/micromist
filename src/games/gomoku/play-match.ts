import { clearLocalProgress, loadLocalProgress, saveLocalProgress } from "../local-persist";
import { chooseMove } from "./ai";
import {
  asRules,
  canActOn,
  clampCapturesToWin,
  cloneState,
  emptyState,
  fitsCapture,
  flipShown,
  isOver,
  liftShown,
  other,
  parseState,
  pickFlipStone,
  placeShown,
  play,
  playTurn,
  type GameState,
} from "./engine";
import {
  asDifficulty,
  asOpponent,
  SLUG,
  seatToPlayer,
  type GomokuPlayState,
  type Persist,
} from "./play-state";

const SERIES_BEAT_MS = 500;

export function emit(s: GomokuPlayState): void {
  scheduleAi(s);
  persist(s);
  paint(s);
  s.listeners.forEach((fn) => fn());
}

export function boardState(s: GomokuPlayState): GameState | null {
  if (s.roomCode) return s.state;
  return s.phase === "play" ? s.state : null;
}

export function canPlayIndex(s: GomokuPlayState, index: number): boolean {
  const state = boardState(s);
  if (!state || isOver(state) || !canActOn(state, index)) return false;
  if (s.roomCode) {
    const myColor = s.you ? seatToPlayer(s.you.seat) : null;
    return Boolean(myColor && s.roomPhase === "playing" && state.turn === myColor);
  }
  return (
    !s.thinking &&
    !s.scripting &&
    (s.settings.opponent !== "ai" || state.turn === s.settings.humanColor)
  );
}

export function paint(s: GomokuPlayState): void {
  const state = boardState(s);
  const last = state?.lastMove;
  const idx = state && last != null && state.board[last] ? last : null;
  if (state && idx != null && idx !== s.revealedMove) {
    s.grid?.revealCell(Math.floor(idx / state.size), idx % state.size);
  }
  s.revealedMove = idx;
  s.grid?.resize();
}

export function onPointClick(s: GomokuPlayState, index: number): void {
  if (s.roomCode) {
    const myColor = s.you ? seatToPlayer(s.you.seat) : null;
    if (
      !myColor ||
      !s.state ||
      s.roomPhase !== "playing" ||
      isOver(s.state) ||
      s.state.turn !== myColor
    ) {
      return;
    }
    s.client?.move(index);
    return;
  }
  if (s.thinking || s.scripting || isOver(s.state)) return;
  if (s.settings.opponent === "ai" && s.state.turn !== s.settings.humanColor) return;
  if (s.settings.opponent === "ai" && s.settings.rules === "series") {
    onSeriesPoint(s, index);
    return;
  }
  const next = play(s.state, index);
  if (!next) return;
  s.history.push(cloneState(s.state));
  s.state = next;
  emit(s);
}

export function onDismissDialog(s: GomokuPlayState): void {
  if (s.roomCode && s.undoFrom && s.you && s.undoFrom !== s.you.playerId) {
    s.client?.respondUndo(false);
  }
}

export function onUndo(s: GomokuPlayState): void {
  if (s.roomCode) {
    if (!s.you || s.undoFrom) return;
    s.peerHint = "";
    s.client?.requestUndo();
    return;
  }
  if (s.thinking || s.history.length === 0) return;
  clearAi(s);
  const classicAi =
    s.settings.opponent === "ai" &&
    s.settings.rules === "classic" &&
    !s.state.pending &&
    s.history.length >= 2;
  const steps = classicAi ? 2 : 1;
  for (let i = 0; i < steps; i++) {
    const prev = s.history.pop();
    if (prev) s.state = prev;
  }
  emit(s);
}

function freshState(s: GomokuPlayState): GameState {
  return emptyState({
    rules: s.settings.rules,
    capturesToWin: s.settings.capturesToWin,
  });
}

export function beginBoard(s: GomokuPlayState, state: GameState): void {
  s.matchEpoch += 1;
  s.state = state;
}

export function startLocal(s: GomokuPlayState): void {
  clearAi(s);
  s.history = [];
  beginBoard(s, freshState(s));
  s.phase = "play";
  emit(s);
}

export function doRestart(s: GomokuPlayState): void {
  if (s.roomCode) return;
  clearAi(s);
  s.history = [];
  beginBoard(s, freshState(s));
  emit(s);
}

export function goMenu(s: GomokuPlayState, clearProgress: boolean): void {
  if (!clearProgress) persist(s);
  clearAi(s);
  s.history = [];
  s.phase = "menu";
  s.state = emptyState();
  if (clearProgress) clearLocalProgress(SLUG);
  emit(s);
}

export function setMenuParam(s: GomokuPlayState, id: string, value: string | number): void {
  if (s.phase !== "menu" || s.roomCode) return;
  const text = String(value);
  if (id === "joinCode") {
    s.joinCode = text;
    s.joinError = "";
    emit(s);
    return;
  }
  if (id === "mode") s.settings = { ...s.settings, opponent: asOpponent(text) };
  if (id === "difficulty") s.settings = { ...s.settings, difficulty: asDifficulty(text) };
  if (id === "humanColor") s.settings = { ...s.settings, humanColor: text === "2" ? 2 : 1 };
  if (id === "rules") s.settings = { ...s.settings, rules: asRules(text) };
  if (id === "capturesToWin") {
    s.settings = { ...s.settings, capturesToWin: clampCapturesToWin(value) };
  }
  emit(s);
}

export function loadUnfinishedProgress(): Persist | null {
  const data = loadLocalProgress<Persist>(SLUG);
  const state = data?.state ? parseState(data.state) : null;
  if (!data || data.screen !== "playing" || !state) return null;
  if (data.settings?.opponent === "online") return null;
  if (state.moves.length === 0 || state.winner !== 0) {
    clearLocalProgress(SLUG);
    return null;
  }
  return {
    screen: "playing",
    settings: {
      opponent: data.settings?.opponent === "local" ? "local" : "ai",
      difficulty: asDifficulty(data.settings?.difficulty ?? "normal"),
      humanColor: data.settings?.humanColor === 2 ? 2 : 1,
      rules: asRules(data.settings?.rules ?? state.rules),
      capturesToWin: clampCapturesToWin(data.settings?.capturesToWin ?? state.capturesToWin),
    },
    state,
  };
}

export function resumeLocal(s: GomokuPlayState): void {
  const data = loadUnfinishedProgress();
  if (!data) {
    emit(s);
    return;
  }
  clearAi(s);
  s.settings = data.settings;
  s.history = [];
  s.state = data.state;
  s.phase = "play";
  emit(s);
}

export function hydrate(s: GomokuPlayState): void {
  const data = loadUnfinishedProgress();
  if (data) s.settings = data.settings;
}

export function persist(s: GomokuPlayState): void {
  if (s.roomCode || s.phase !== "play") return;
  if (s.settings.opponent === "online") return;
  if (s.state.moves.length === 0 || s.state.winner !== 0) {
    clearLocalProgress(SLUG);
    return;
  }
  saveLocalProgress<Persist>(SLUG, {
    screen: "playing",
    settings: s.settings,
    state: s.state,
  });
}

function onSeriesPoint(s: GomokuPlayState, index: number): void {
  const state = s.state;
  if (state.pending?.kind === "remove") {
    const selected = state.pending.selected.includes(index)
      ? state.pending.selected.filter((cell) => cell !== index)
      : state.pending.selected.concat(index);
    if (!fitsCapture(state.board, state.size, selected)) return;
    if (selected.length < 5) {
      s.state = {
        ...state,
        pending: { kind: "remove", eligible: state.pending.eligible, selected },
        winLine: state.pending.eligible,
      };
      emit(s);
      return;
    }
    const lifted = liftShown(state, selected);
    if (!lifted) return;
    continueSeries(s, lifted, false);
    return;
  }
  if (state.pending?.kind === "flip") {
    if (state.board[index] !== other(state.turn)) return;
    holdFlip(s, state, index, false);
    return;
  }
  const placed = placeShown(state, index);
  if (!placed) return;
  s.history.push(cloneState(state));
  continueSeries(s, placed, false);
}

/** Show a five, then the lift, then the flipped stone, each held so a chain stays readable. */
function continueSeries(s: GomokuPlayState, state: GameState, autoFlip: boolean): void {
  const gen = s.scriptGen;
  s.flipHint = null;
  s.state = state;
  if (state.winner !== 0) {
    s.scripting = false;
    emit(s);
    return;
  }
  if (state.pending?.kind === "flip") {
    if (!autoFlip) {
      s.scripting = false;
      emit(s);
      return;
    }
    const flip = pickFlipStone(state);
    if (flip == null) {
      s.scripting = false;
      emit(s);
      return;
    }
    holdFlip(s, state, flip, true);
    return;
  }
  if (state.pending?.kind === "remove") {
    if (!autoFlip) {
      s.scripting = false;
      emit(s);
      return;
    }
    s.scripting = true;
    s.state = { ...state, winLine: state.pending.eligible };
    emit(s);
    arm(s, gen, SERIES_BEAT_MS, () => {
      const lifted = liftShown(s.state);
      if (!lifted) {
        s.scripting = false;
        emit(s);
        return;
      }
      continueSeries(s, lifted, true);
    });
    return;
  }
  const line = state.winLine;
  if (line && line.length >= 5 && !state.pending) {
    s.scripting = true;
    emit(s);
    arm(s, gen, SERIES_BEAT_MS, () => {
      if (line.length > 5 && !autoFlip) {
        s.state = { ...state, pending: { kind: "remove", eligible: line.slice(), selected: [] } };
        s.scripting = false;
        emit(s);
        return;
      }
      const lifted = liftShown(state);
      if (!lifted) {
        s.scripting = false;
        emit(s);
        return;
      }
      continueSeries(s, lifted, autoFlip);
    });
    return;
  }
  s.scripting = false;
  emit(s);
}

function holdFlip(s: GomokuPlayState, state: GameState, index: number, autoFlip: boolean): void {
  const gen = s.scriptGen;
  s.scripting = true;
  s.flipHint = index;
  s.state = state;
  emit(s);
  arm(s, gen, SERIES_BEAT_MS, () => {
    s.flipHint = null;
    const flipped = flipShown(state, index);
    if (!flipped) {
      s.scripting = false;
      emit(s);
      return;
    }
    continueSeries(s, flipped, autoFlip);
  });
}

function arm(s: GomokuPlayState, gen: number, ms: number, fn: () => void): void {
  s.aiTimer = window.setTimeout(() => {
    s.aiTimer = null;
    if (gen !== s.scriptGen) return;
    fn();
  }, ms);
}

export function scheduleAi(s: GomokuPlayState): void {
  const needsAi =
    !s.roomCode &&
    s.phase === "play" &&
    s.settings.opponent === "ai" &&
    !isOver(s.state) &&
    s.state.turn !== s.settings.humanColor;
  if (!needsAi) return;
  if (s.scripting || s.thinking || s.aiTimer != null) return;
  const from = s.state;
  const difficulty = s.settings.difficulty;
  const gen = s.scriptGen;
  s.thinking = true;
  s.aiTimer = window.setTimeout(() => {
    s.aiTimer = null;
    s.thinking = false;
    if (gen !== s.scriptGen) return;
    if (from.rules === "series") {
      if (from.pending) {
        s.history.push(cloneState(from));
        continueSeries(s, from, true);
        return;
      }
      const placed = placeShown(from, chooseMove(from, difficulty));
      if (!placed) {
        emit(s);
        return;
      }
      s.history.push(cloneState(from));
      continueSeries(s, placed, true);
      return;
    }
    const next = playTurn(from, chooseMove(from, difficulty));
    if (next) {
      s.history.push(cloneState(from));
      s.state = next;
    }
    emit(s);
  }, 80);
}

export function clearAi(s: GomokuPlayState): void {
  s.scriptGen += 1;
  if (s.aiTimer != null) {
    window.clearTimeout(s.aiTimer);
    s.aiTimer = null;
  }
  s.thinking = false;
  s.scripting = false;
  s.flipHint = null;
}
