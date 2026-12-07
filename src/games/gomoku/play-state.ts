import type { SessionContext } from "../../platform/play";
import type { GridBoard } from "../../platform/play/grid-board";
import { isShareRoomId, parseRoomId } from "../../../shared/multiplayer";
import type { Difficulty } from "./ai";
import {
  DEFAULT_CAPTURES_TO_WIN,
  emptyState,
  type GameState,
  type Player,
  type Rules,
} from "./engine";
import type { GomokuOnlineClient, Phase, RoomPlayer, Seat } from "./online";

export const SLUG = "gomoku";

export type Opponent = "ai" | "local" | "online";

export type Settings = {
  opponent: Opponent;
  difficulty: Difficulty;
  humanColor: Player;
  rules: Rules;
  capturesToWin: number;
};

export type Persist = {
  screen: "playing";
  settings: Settings;
  state: GameState;
};

export type You = {
  playerId: string;
  seat: Seat;
};

export const DEFAULT_SETTINGS: Settings = {
  opponent: "ai",
  difficulty: "normal",
  humanColor: 1,
  rules: "classic",
  capturesToWin: DEFAULT_CAPTURES_TO_WIN,
};

export type GomokuPlayState = {
  ctx: SessionContext;
  listeners: Set<() => void>;
  phase: "menu" | "play";
  settings: Settings;
  state: GameState;
  thinking: boolean;
  scripting: boolean;
  scriptGen: number;
  flipHint: number | null;
  aiTimer: number | null;
  history: GameState[];
  roomRules: Rules;
  roomCapturesToWin: number;
  matchEpoch: number;
  configSentForRoom: string;
  pendingConfig: string | null;
  joinCode: string;
  joinError: string;
  boardHost: HTMLElement | null;
  grid: GridBoard | null;
  revealedMove: number | null;
  roomCode: string;
  client: GomokuOnlineClient | null;
  you: You | null;
  roomPhase: Phase | "connecting";
  players: RoomPlayer[];
  roomError: string;
  roomClosed: boolean;
  peerHint: string;
  undoFrom: string | null;
};

export function createPlayState(ctx: SessionContext): GomokuPlayState {
  return {
    ctx,
    listeners: new Set(),
    phase: "menu",
    settings: { ...DEFAULT_SETTINGS },
    state: emptyState(),
    thinking: false,
    scripting: false,
    scriptGen: 0,
    flipHint: null,
    aiTimer: null,
    history: [],
    roomRules: "classic",
    roomCapturesToWin: DEFAULT_CAPTURES_TO_WIN,
    matchEpoch: 0,
    configSentForRoom: "",
    pendingConfig: null,
    joinCode: "",
    joinError: "",
    boardHost: null,
    grid: null,
    revealedMove: null,
    roomCode: "",
    client: null,
    you: null,
    roomPhase: "connecting",
    players: [],
    roomError: "",
    roomClosed: false,
    peerHint: "",
    undoFrom: null,
  };
}

export function asDifficulty(value: string): Difficulty {
  if (value === "easy" || value === "hard") return value;
  return "normal";
}

export function asOpponent(value: string): Opponent {
  if (value === "local" || value === "online") return value;
  return "ai";
}

export function normalizeRoomCode(value: string): string {
  const raw = value.trim().toLowerCase();
  return parseRoomId(raw)?.roomId ?? raw;
}

export function isRoomCode(value: string): boolean {
  return isShareRoomId(value);
}

export function seatToPlayer(seat: Seat): Player | null {
  if (seat === "red") return 1;
  if (seat === "blue") return 2;
  return null;
}

export function occupant(players: RoomPlayer[], seat: "red" | "blue"): RoomPlayer | undefined {
  return players.find((p) => p.seat === seat);
}
