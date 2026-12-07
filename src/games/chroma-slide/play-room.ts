import {
  OnlineRoomClient,
  getOrCreatePlayerIdForGame,
  type Seat,
} from "../../multiplayer/OnlineRoomClient";
import { roomIdForGame } from "../../../shared/multiplayer";
import type { ChromaPublicState } from "../../../shared/chroma-slide/observe";
import { EMPTY, type PuzzleState } from "./engine";
import { dict } from "./play-chrome";
import { emit } from "./play-match";
import type { ChromaPlayState } from "./play-state";
import { SLUG } from "./progress";

function isPublicState(value: unknown): value is ChromaPublicState {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<ChromaPublicState>;
  return Array.isArray(row.board) && !!row.config && typeof row.config === "object";
}

function readPublic(payload: Record<string, unknown>): ChromaPublicState | null {
  if (isPublicState(payload.publicState)) return payload.publicState;
  const observation = payload.observation;
  if (observation && typeof observation === "object") {
    const nested = (observation as { publicState?: unknown }).publicState;
    if (isPublicState(nested)) return nested;
  }
  return null;
}

function puzzleFromPublic(pub: ChromaPublicState): PuzzleState | null {
  if (pub.board.length === 0) return null;
  const size = pub.config.size;
  const board: number[] = [];
  let emptyIndex = 0;
  for (const row of pub.board) {
    for (const cell of row) {
      if (cell.empty || cell.color == null) {
        emptyIndex = board.length;
        board.push(EMPTY);
      } else {
        board.push(cell.color);
      }
    }
  }
  if (board.length !== size * size) return null;
  return {
    preset: pub.config.preset,
    size,
    colorCount: pub.config.colorCount,
    board,
    emptyIndex,
    steps: pub.steps,
  };
}

export function claimPlayer(s: ChromaPlayState): void {
  s.roomClient?.send("claim_seat", { seat: "player" });
}

export function enterRoom(s: ChromaPlayState, code: string): void {
  s.roomCode = code;
  s.phase = "menu";
  const room = new OnlineRoomClient("chroma-slide");
  const playerId = getOrCreatePlayerIdForGame("chroma-slide");
  s.roomClient = room;
  room.connect(code, {
    onOpen: () => {
      s.roomError = "";
      room.join({ playerId });
      emit(s);
    },
    onWelcome: (payload) => {
      s.you = { playerId: payload.playerId, seat: payload.seat };
      emit(s);
    },
    onRoom: (payload) => {
      const leavingMatch =
        payload.phase === "lobby" && (s.roomPhase === "playing" || s.roomPhase === "over");
      s.roomPhase = payload.phase;
      s.roomPlayers = payload.players;
      if (leavingMatch) {
        s.pub = null;
        s.puzzle = null;
      }
      emit(s);
    },
    onError: (payload) => {
      s.roomError = payload.message;
      emit(s);
    },
    onRoomClosed: () => {
      s.roomClosed = true;
      emit(s);
    },
    onClose: () => {
      if (s.roomClosed) return;
      s.roomError = dict(s.ctx.locale).roomReconnecting;
      emit(s);
    },
    onMessage: (type, payload) => {
      if (type === "seated") {
        const seated = payload.you;
        if (seated && typeof seated === "object") {
          const body = seated as { playerId?: unknown; seat?: unknown };
          if (typeof body.playerId === "string" && typeof body.seat === "string") {
            s.you = { playerId: body.playerId, seat: body.seat as Seat };
          }
        }
      }
      if (type === "start") s.matchEpoch += 1;
      const next = readPublic(payload);
      if (next && (type === "state" || type === "move_applied" || type === "your_turn" || type === "observation")) {
        s.pub = next;
        s.puzzle = puzzleFromPublic(next);
        s.roomError = "";
        emit(s);
      }
    },
  });
}

export function leaveRoom(s: ChromaPlayState, clearUrl: boolean): void {
  s.roomClient?.close();
  s.roomClient = null;
  s.roomCode = "";
  s.you = null;
  s.roomPlayers = [];
  s.pub = null;
  s.puzzle = null;
  s.roomError = "";
  s.roomClosed = false;
  s.phase = "menu";
  if (clearUrl) s.ctx.setSearch(new URLSearchParams(), { replace: true });
}

/** Returns true when a new room connection was started (caller should skip emit). */
export function syncRoom(s: ChromaPlayState): boolean {
  const room = roomIdForGame(s.ctx.search.get("room") ?? "", SLUG);
  if (room && room !== s.roomCode) {
    leaveRoom(s, false);
    enterRoom(s, room);
    return true;
  }
  if (!room && s.roomCode) {
    leaveRoom(s, false);
  }
  return false;
}
