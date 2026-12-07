import { isSeatedSeat, normalizePlayerKind, type Role, type Seat } from "../../shared/multiplayer";
import type { RoomCore } from "./room-core";
import type { RoomSocket, SessionAttachment } from "./types";

export function send(ws: RoomSocket, type: string, payload: unknown): void {
  try {
    ws.send(JSON.stringify({ type, payload }));
  } catch {
    /* closed */
  }
}

export function broadcast(room: RoomCore, type: string, payload: unknown): void {
  const raw = JSON.stringify({ type, payload });
  for (const sock of room.sessions.keys()) {
    try {
      sock.send(raw);
    } catch {
      /* closed */
    }
  }
}

export function broadcastExcept(room: RoomCore, except: RoomSocket, type: string, payload: unknown): void {
  const raw = JSON.stringify({ type, payload });
  for (const sock of room.sessions.keys()) {
    if (sock === except) continue;
    try {
      sock.send(raw);
    } catch {
      /* closed */
    }
  }
}

export function welcomeBody(
  room: RoomCore,
  playerId: string,
  seat: Seat,
  role: Role,
  kind: SessionAttachment["kind"],
) {
  return {
    playerId,
    seat,
    role,
    kind: normalizePlayerKind(kind),
    canConfig: room.hostId === playerId,
  };
}

export function roomPayload(room: RoomCore) {
  const players = [...room.players.values()]
    .filter((p) => isSeatedSeat(p.seat) || p.connected)
    .map((p) => ({
      playerId: p.playerId,
      name: p.name,
      seat: p.seat,
      role: p.role,
      ready: p.ready,
      rematch: p.rematch,
      connected: p.connected,
      kind: normalizePlayerKind(p.kind),
    }));
  return {
    players,
    config: room.adapter?.getPublicConfig() ?? {},
    phase: room.phase,
    game: room.gameSlug,
  };
}

export function sendRoom(room: RoomCore, ws: RoomSocket): void {
  send(ws, "room", roomPayload(room));
}

export function broadcastRoom(room: RoomCore): void {
  broadcast(room, "room", roomPayload(room));
}
