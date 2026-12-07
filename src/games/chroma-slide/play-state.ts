import type { GameSnapshot, SessionContext } from "../../platform/play";
import type { GridBoard } from "../../platform/play/grid-board";
import type { OnlineRoomClient, Phase, RoomPlayer, Seat } from "../../multiplayer/OnlineRoomClient";
import type { ChromaPublicState } from "../../../shared/chroma-slide/observe";
import type { PresetId, PuzzleState } from "./engine";
import { loadScores, type ChromaScores } from "./scores";

export type You = { playerId: string; seat: Seat; name?: string };

export type ChromaPlayState = {
  ctx: SessionContext;
  listeners: Set<() => void>;
  phase: "menu" | "play";
  preset: PresetId;
  puzzle: PuzzleState | null;
  hoverIndex: number | null;
  scores: ChromaScores;
  dialog: GameSnapshot["dialog"];
  boardHost: HTMLElement | null;
  grid: GridBoard | null;
  recordedWin: boolean;
  startedAt: number | null;
  matchEpoch: number;
  roomCode: string;
  roomClient: OnlineRoomClient | null;
  you: You | null;
  roomPhase: Phase;
  roomPlayers: RoomPlayer[];
  pub: ChromaPublicState | null;
  roomError: string;
  roomClosed: boolean;
};

export function createPlayState(ctx: SessionContext): ChromaPlayState {
  return {
    ctx,
    listeners: new Set(),
    phase: "menu",
    preset: "easy",
    puzzle: null,
    hoverIndex: null,
    scores: loadScores(),
    dialog: undefined,
    boardHost: null,
    grid: null,
    recordedWin: false,
    startedAt: null,
    matchEpoch: 0,
    roomCode: "",
    roomClient: null,
    you: null,
    roomPhase: "lobby",
    roomPlayers: [],
    pub: null,
    roomError: "",
    roomClosed: false,
  };
}
