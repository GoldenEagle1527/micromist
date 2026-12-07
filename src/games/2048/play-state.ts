import type { GameSnapshot, SessionContext } from "../../platform/play";
import type { GridBoard } from "../../platform/play/grid-board";
import type { GameState } from "./engine";
import { loadScores, type Game2048Scores } from "./scores";

export type Game2048PlayState = {
  ctx: SessionContext;
  listeners: Set<() => void>;
  phase: "menu" | "play";
  state: GameState | null;
  scores: Game2048Scores;
  dialog: GameSnapshot["dialog"];
  boardHost: HTMLElement | null;
  grid: GridBoard | null;
  merged: Set<number>;
  spawnIndex: number | null;
  wonDialogShown: boolean;
  recordedOver: boolean;
  startedAt: number | null;
  matchEpoch: number;
  swipeStart: { x: number; y: number } | null;
  boardListeners: {
    onKey: (event: KeyboardEvent) => void;
    onTouchStart: (event: TouchEvent) => void;
    onTouchMove: (event: TouchEvent) => void;
    onTouchEnd: (event: TouchEvent) => void;
    onTouchCancel: () => void;
  } | null;
};

export function createPlayState(ctx: SessionContext): Game2048PlayState {
  return {
    ctx,
    listeners: new Set(),
    phase: "menu",
    state: null,
    scores: loadScores(),
    dialog: undefined,
    boardHost: null,
    grid: null,
    merged: new Set(),
    spawnIndex: null,
    wonDialogShown: false,
    recordedOver: false,
    startedAt: null,
    matchEpoch: 0,
    swipeStart: null,
    boardListeners: null,
  };
}
