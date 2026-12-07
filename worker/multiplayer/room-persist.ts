import { replacePlayersFromSnapshot } from "./presence";
import type { RoomCore } from "./room-core";
import type { PersistedRoom } from "./types";

export const STORAGE_KEY = "room_v1";

export function buildPersistedRoom(room: RoomCore): PersistedRoom | null {
  if (room.gameSlug === "unknown") return null;
  return {
    v: 1,
    gameSlug: room.gameSlug,
    roomCode: room.roomCode,
    phase: room.phase,
    hostId: room.hostId,
    players: [...room.players.values()].map((p) => ({
      ...p,
      connected: false,
      ready: false,
    })),
    adapter: room.adapter?.serialize() ?? null,
  };
}

/** Reload seats as offline. Caller overlays live sockets, then hydrates the adapter. */
export function applyPersistedRoom(room: RoomCore, snap: PersistedRoom | undefined): void {
  if (!snap || snap.v !== 1) return;
  if (snap.gameSlug) room.gameSlug = snap.gameSlug;
  if (snap.roomCode) room.roomCode = snap.roomCode;
  room.phase = snap.phase ?? "lobby";
  room.hostId = snap.hostId ?? null;
  replacePlayersFromSnapshot(room.players, snap.players ?? []);
}
