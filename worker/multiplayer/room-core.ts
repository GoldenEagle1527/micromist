import type { Phase } from "../../shared/multiplayer";
import type { GameRoomAdapter } from "./adapter";
import type { HttpMailbox } from "./http-mailbox";
import type { PlayerRecord, RoomSocket, SessionAttachment } from "./types";

/** Mutable room bag. GameRoom holds one; modules take it instead of `this`. */
export type RoomCore = {
  sessions: Map<RoomSocket, SessionAttachment>;
  players: Map<string, PlayerRecord>;
  phase: Phase;
  hostId: string | null;
  gameSlug: string;
  roomCode: string;
  adapter: GameRoomAdapter | null;
  httpByPlayer: Map<string, HttpMailbox>;
};

export type RoomHooks = {
  persist: () => void;
  ensureAdapter: () => void;
  recycle: () => void;
};

export function emptyRoomCore(): RoomCore {
  return {
    sessions: new Map(),
    players: new Map(),
    phase: "lobby",
    hostId: null,
    gameSlug: "unknown",
    roomCode: "",
    adapter: null,
    httpByPlayer: new Map(),
  };
}

export function emptyAttachment(): SessionAttachment {
  return {
    playerId: "",
    seat: "spectator",
    role: "spectator",
    name: "",
    kind: "human",
  };
}
