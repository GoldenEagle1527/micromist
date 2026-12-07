import { isShareRoomId, parseRoomId, roomIdForGame } from "../../../shared/multiplayer";
import type { SessionContext } from "../../platform/play";
import type { GridBoard } from "../../platform/play/grid-board";
import type { AiInstance } from "./ai";
import type { BoardMarks } from "./boardRenderer";
import {
  COLOR_BLUE,
  COLOR_RED,
  type AnimationFrame,
  type FullState,
  type GameInstance,
  type MoveResult,
  type PlayerColor,
} from "./engine";
import { explosiveEn, explosiveZh } from "./i18n";
import type {
  ExplosiveOnlineClient,
  HostColor,
  Phase,
  Role,
  RoomConfig,
  RoomPlayer,
  Seat,
} from "./online";
import { loadSettings, loadSoloPersist, type OpponentMode, type Settings, type SoloPersist } from "./settings";

export type OnlinePhase = Phase | "idle" | "connecting" | "reconnecting";

export type ExplosivePlayState = {
  ctx: SessionContext;
  listeners: Set<() => void>;
  phase: "menu" | "play";
  settings: Settings;
  joinCode: string;
  pendingRestore: SoloPersist | null;
  localSession: number;
  turn: PlayerColor;
  counts: { red: number; blue: number };
  matchEpoch: number;
  gameOver: boolean;
  winReason: string;
  winner: MoveResult["winner"];
  tip: string;
  busy: boolean;
  roomCode: string;
  shareLink: string;
  onlinePhase: OnlinePhase;
  onlineSeat: Seat;
  onlineRole: Role;
  onlinePlayers: RoomPlayer[];
  onlineConfig: RoomConfig | null;
  onlineStatus: string;
  myColor: PlayerColor | null;
  game: GameInstance | null;
  renderer: GridBoard | null;
  boardMarks: BoardMarks;
  ai: AiInstance | null;
  animating: boolean;
  playerColor: PlayerColor;
  aiColor: PlayerColor;
  client: ExplosiveOnlineClient | null;
  moveTimeout: ReturnType<typeof setTimeout> | null;
  intentionalLeave: boolean;
  configSentForRoom: string | null;
  pendingConfig: string | null;
  pendingOnlineStart: { config: RoomConfig; yourColor: HostColor | null } | null;
  pendingOnlineState: {
    fullState: FullState;
    lastMove?: { row: number; col: number };
    animationFrames?: AnimationFrame[];
  } | null;
  resizeCleanup: (() => void) | null;
  host: HTMLElement | null;
};

export function asOpponent(value: string): OpponentMode {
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

export function queryRoomId(s: ExplosivePlayState): string | null {
  return roomIdForGame(s.ctx.search.get("room") ?? "", "explosive-chess");
}

export function emit(s: ExplosivePlayState): void {
  s.listeners.forEach((fn) => fn());
}

export function createPlayState(ctx: SessionContext): ExplosivePlayState {
  const roomFromQuery = roomIdForGame(ctx.search.get("room") ?? "", "explosive-chess");
  const dict = ctx.locale === "zh" ? explosiveZh : explosiveEn;
  return {
    ctx,
    listeners: new Set(),
    phase: "menu",
    settings: loadSettings(),
    joinCode: "",
    pendingRestore: loadSoloPersist(roomFromQuery ?? ""),
    localSession: 0,
    turn: COLOR_RED,
    counts: { red: 0, blue: 0 },
    matchEpoch: 0,
    gameOver: false,
    winReason: "",
    winner: null,
    tip: dict.tipClick,
    busy: false,
    roomCode: "",
    shareLink: "",
    onlinePhase: "idle",
    onlineSeat: "spectator",
    onlineRole: "spectator",
    onlinePlayers: [],
    onlineConfig: null,
    onlineStatus: "",
    myColor: null,
    game: null,
    renderer: null,
    boardMarks: { lastMove: null, flash: null },
    ai: null,
    animating: false,
    playerColor: COLOR_RED,
    aiColor: COLOR_BLUE,
    client: null,
    moveTimeout: null,
    intentionalLeave: false,
    configSentForRoom: null,
    pendingConfig: null,
    pendingOnlineStart: null,
    pendingOnlineState: null,
    resizeCleanup: null,
    host: null,
  };
}
