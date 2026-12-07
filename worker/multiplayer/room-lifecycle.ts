import { isSeatedSeat } from "../../shared/multiplayer";
import { HttpMailbox } from "./http-mailbox";
import { broadcastExcept, broadcastRoom, send } from "./room-io";
import type { RoomCore, RoomHooks } from "./room-core";
import type { RoomSocket } from "./types";

export function anySeatedPlayerConnected(room: RoomCore): boolean {
  for (const p of room.players.values()) {
    if (isSeatedSeat(p.seat) && p.connected) return true;
  }
  return false;
}

export async function recycleRoom(room: RoomCore, clearStorage: () => Promise<void>): Promise<void> {
  const leftover = [...room.sessions.keys()];
  for (const sock of leftover) {
    send(sock, "room_closed", { reason: "room_recycled" });
    try {
      sock.close?.(4001, "room recycled");
    } catch {
      /* ignore */
    }
  }
  room.sessions.clear();
  room.httpByPlayer.clear();
  room.players.clear();
  room.phase = "lobby";
  room.hostId = null;
  room.adapter?.onRecycle();
  await clearStorage();
}

export function handleDisconnect(room: RoomCore, ws: RoomSocket, hooks: RoomHooks): void {
  const session = room.sessions.get(ws);
  room.sessions.delete(ws);
  if (ws instanceof HttpMailbox) {
    for (const [id, box] of room.httpByPlayer) {
      if (box === ws) room.httpByPlayer.delete(id);
    }
  }

  if (session?.playerId) {
    const stillOpen = [...room.sessions.values()].some((s) => s.playerId === session.playerId);
    if (!stillOpen) {
      const player = room.players.get(session.playerId);
      if (player) {
        player.connected = false;
        player.ready = false;
      }
      if (isSeatedSeat(session.seat) && (room.phase === "playing" || room.phase === "over")) {
        broadcastExcept(room, ws, "peer_left", {
          playerId: session.playerId,
          seat: session.seat,
        });
      }
      if (!anySeatedPlayerConnected(room)) {
        hooks.recycle();
        return;
      }
      broadcastRoom(room);
      hooks.persist();
    }
  } else if (!anySeatedPlayerConnected(room) && room.players.size > 0) {
    hooks.recycle();
  }
}
