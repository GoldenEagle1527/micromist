import { isSeatedSeat, normalizePlayerKind, playerKindFromJoin, type Role, type Seat } from "../../shared/multiplayer";
import { assignAutoSeat, decideClaim, type PlaySeat } from "./seating";
import { broadcastRoom, send, sendRoom, welcomeBody } from "./room-io";
import type { RoomCore, RoomHooks } from "./room-core";
import type { JoinResult, PlayerRecord, RoomSocket, SessionAttachment } from "./types";

export function canConfigure(room: RoomCore, session: SessionAttachment): boolean {
  return session.role === "host" || session.playerId === room.hostId;
}

export function attach(room: RoomCore, ws: RoomSocket, attachment: SessionAttachment): void {
  ws.serializeAttachment(attachment);
  room.sessions.set(ws, attachment);
}

export function requireJoined(room: RoomCore, ws: RoomSocket): SessionAttachment | null {
  const session = room.sessions.get(ws);
  if (!session?.playerId) {
    send(ws, "error", { message: "Join first" });
    return null;
  }
  return session;
}

export function seatedPlayers(room: RoomCore, opts?: { connectedOnly?: boolean }): PlayerRecord[] {
  return [...room.players.values()].filter(
    (p) => isSeatedSeat(p.seat) && (!opts?.connectedOnly || p.connected),
  );
}

export function refreshAttachmentSeat(room: RoomCore, playerId: string, seat: Seat, role?: Role): void {
  for (const [ws, session] of room.sessions) {
    if (session.playerId !== playerId) continue;
    const next = { ...session, seat, role: role ?? session.role };
    ws.serializeAttachment(next);
    room.sessions.set(ws, next);
    send(ws, "welcome", welcomeBody(room, playerId, next.seat, next.role, next.kind));
  }
}

export function handleJoin(room: RoomCore, ws: RoomSocket, payload: Record<string, unknown>, hooks: RoomHooks): void {
  hooks.ensureAdapter();
  if (!room.adapter) {
    send(ws, "error", { message: `Unknown game: ${room.gameSlug}` });
    return;
  }

  const playerId = typeof payload.playerId === "string" ? payload.playerId.trim() : "";
  if (!playerId) {
    send(ws, "error", { message: "playerId required" });
    return;
  }
  const name =
    typeof payload.name === "string" && payload.name.trim()
      ? payload.name.trim().slice(0, 20)
      : "Player";

  if (typeof payload.game === "string" && payload.game.trim()) {
    const g = payload.game.trim().toLowerCase();
    if (room.gameSlug !== "unknown" && g !== room.gameSlug) {
      send(ws, "error", { message: `Room is for ${room.gameSlug}, not ${g}` });
      return;
    }
  }

  const existing = room.players.get(playerId);
  const kind = playerKindFromJoin(payload.kind, existing?.kind);
  // Same playerId is the same person: red, blue, or spectator. A new id is not.
  if (existing) {
    existing.name = name;
    existing.connected = true;
    existing.kind = kind;
    const role: Role =
      existing.role === "host" || existing.role === "guest" || existing.role === "spectator"
        ? existing.role
        : "spectator";
    existing.role = role;
    attach(room, ws, { playerId, seat: existing.seat, role, name, kind });
    send(ws, "welcome", welcomeBody(room, playerId, existing.seat, role, kind));
    room.adapter.onSeated?.(ws, existing, { reclaimed: true });
    sendRoom(room, ws);
    if (room.phase === "playing" || room.phase === "over") {
      room.adapter.onReclaimSync(ws, existing);
    }
    broadcastRoom(room);
    if (room.phase === "lobby") room.adapter.tryStartGame();
    hooks.persist();
    return;
  }

  const assigned = room.adapter.explicitSeating
    ? ({ seat: "spectator", role: "spectator" } as JoinResult)
    : assignAutoSeat({
        playerId,
        hostPreferred: room.adapter.hostSeat() ?? "red",
        players: room.players.values(),
      });
  const player: PlayerRecord = {
    playerId,
    name,
    seat: assigned.seat,
    role: assigned.role,
    ready: false,
    rematch: false,
    connected: true,
    kind,
  };
  room.players.set(playerId, player);
  // First person in the room may set config even while they are still a spectator.
  if (!room.hostId) room.hostId = playerId;

  attach(room, ws, {
    playerId,
    seat: assigned.seat,
    role: assigned.role,
    name,
    kind,
  });
  send(ws, "welcome", welcomeBody(room, playerId, assigned.seat, assigned.role, kind));
  room.adapter.onSeated?.(ws, player, { reclaimed: false });
  sendRoom(room, ws);
  if (room.phase === "playing" || room.phase === "over") {
    room.adapter.onReclaimSync(ws, player);
  }
  broadcastRoom(room);
  if (room.phase === "lobby") room.adapter.tryStartGame();
  hooks.persist();
}

/**
 * Config host is `hostId` (the first connection's playerId), not the red seat
 * and not whoever called create_room. Explosive-chess claim_seat sets role
 * "host" only for that same id, so a blue seat can be the config host and a
 * red seat can be a guest. Claiming a color does not move hostId. The wire
 * field `canConfig` is hostId === playerId. A guest (canConfig false) cannot
 * set config. Phase must still be lobby; the second claimed seat starts the
 * match and locks config for everyone, including the config host.
 */
export function handleClaimSeat(
  room: RoomCore,
  ws: RoomSocket,
  payload: Record<string, unknown>,
  hooks: RoomHooks,
): void {
  const session = requireJoined(room, ws);
  if (!session) return;
  const raw = typeof payload.seat === "string" ? payload.seat.trim().toLowerCase() : "";
  const allowed = room.adapter?.playSeats ?? (["red", "blue"] as const);
  if (!allowed.includes(raw as PlaySeat)) {
    send(ws, "error", {
      message:
        allowed.length === 2 && allowed[0] === "red" && allowed[1] === "blue"
          ? "seat must be red or blue"
          : `seat must be ${allowed.join(" or ")}`,
    });
    return;
  }
  const seat = raw as PlaySeat;
  const player = room.players.get(session.playerId);
  if (!player) {
    send(ws, "error", { message: "Join first" });
    return;
  }
  const decision = decideClaim({
    phase: room.phase,
    hostId: room.hostId,
    player,
    seat,
    players: room.players.values(),
  });
  if (!decision.ok) {
    send(ws, "error", { message: decision.message });
    return;
  }
  if (decision.changed) {
    player.seat = decision.seat;
    player.role = decision.role;
    player.ready = false;
    player.rematch = false;
  }
  refreshAttachmentSeat(room, player.playerId, player.seat, player.role);
  send(ws, "seated", {
    playerId: player.playerId,
    name: player.name,
    seat: player.seat,
    role: player.role,
    kind: normalizePlayerKind(player.kind),
    changed: decision.changed,
    canConfig: room.hostId === player.playerId,
    you: {
      playerId: player.playerId,
      name: player.name,
      seat: player.seat,
      role: player.role,
      kind: normalizePlayerKind(player.kind),
      color: player.seat === "red" || player.seat === "blue" ? player.seat : null,
      canConfig: room.hostId === player.playerId,
    },
  });
  room.adapter?.onSeatClaimed?.(ws, player, { changed: decision.changed });
  broadcastRoom(room);
  if (decision.changed && room.phase === "lobby") room.adapter?.tryStartGame();
  hooks.persist();
}
