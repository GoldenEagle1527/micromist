/**
 * Explicit seating for rooms that do not auto-assign red/blue on join.
 * A new playerId is a spectator. claim_seat / sit takes an empty red or blue seat.
 * The same playerId keeps the seat it already holds, including spectator.
 */
import { isSeatedSeat, type Phase, type Role, type Seat } from "../../shared/multiplayer";
import type { JoinResult, PlayerRecord } from "./types";

export type PlaySeat = "red" | "blue" | "player";

export type ClaimDecision =
  | { ok: true; changed: boolean; seat: PlaySeat; role: Role }
  | { ok: false; message: string };

export function decideClaim(input: {
  phase: Phase;
  hostId: string | null;
  player: PlayerRecord;
  seat: PlaySeat;
  players: Iterable<PlayerRecord>;
}): ClaimDecision {
  const { phase, hostId, player, seat, players } = input;
  if (player.seat === seat) {
    return { ok: true, changed: false, seat, role: player.role };
  }
  if (phase !== "lobby") {
    return { ok: false, message: "Cannot change seats after the match starts" };
  }
  for (const other of players) {
    if (other.playerId !== player.playerId && other.seat === seat) {
      return { ok: false, message: "Seat taken" };
    }
  }
  // "host" here is the config host (hostId), not the red seat. Blue stays host
  // when that playerId connected first. The other seat is always guest.
  const role: Role = hostId === player.playerId ? "host" : "guest";
  return { ok: true, changed: true, seat, role };
}

/** Auto-assign red/blue when the game does not use explicit seating. */
export function assignAutoSeat(input: {
  playerId: string;
  hostPreferred: Seat;
  players: Iterable<PlayerRecord>;
}): JoinResult {
  const hostPreferred = input.hostPreferred;
  const reservedSeats = [...input.players].filter((p) => isSeatedSeat(p.seat));
  const seatedConnected = reservedSeats.filter((p) => p.connected).length;
  const guestSeat: Seat = hostPreferred === "red" ? "blue" : "red";

  if (reservedSeats.length === 0) {
    return { seat: hostPreferred, role: "host" };
  }
  if (reservedSeats.length === 1 && !reservedSeats.some((p) => p.playerId === input.playerId)) {
    return { seat: guestSeat, role: "guest" };
  }
  if (seatedConnected < 2 && reservedSeats.length < 2) {
    const taken = new Set(reservedSeats.map((p) => p.seat));
    if (!taken.has(hostPreferred)) return { seat: hostPreferred, role: "host" };
    if (!taken.has(guestSeat)) return { seat: guestSeat, role: "guest" };
  }
  return { seat: "spectator", role: "spectator" };
}
