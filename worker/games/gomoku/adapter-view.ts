import { isOver, legalActions } from "../../../shared/gomoku/engine";
import { normalizePlayerKind, type Seat } from "../../../shared/multiplayer";
import type { RoomSocket } from "../../multiplayer/adapter";
import type { PlayerRecord } from "../../multiplayer/types";
import { publicConfig, seatToPlayer, type GomokuAdapterState } from "./adapter-state";

export function youFrom(s: GomokuAdapterState, player: PlayerRecord) {
  return {
    playerId: player.playerId,
    name: player.name,
    seat: player.seat,
    role: player.role,
    kind: normalizePlayerKind(player.kind),
    color: seatToPlayer(player.seat),
    canConfig: s.host.hostId === player.playerId,
  };
}

export function publicView(s: GomokuAdapterState) {
  return s.state;
}

export function canMove(s: GomokuAdapterState, seat: Seat): boolean {
  if (s.host.phase !== "playing" || !s.state || isOver(s.state)) return false;
  return seatToPlayer(seat) === s.state.turn;
}

export function observationFor(s: GomokuAdapterState, player: PlayerRecord) {
  const seated = canMove(s, player.seat);
  return {
    phase: s.host.phase,
    you: youFrom(s, player),
    config: publicConfig(s),
    publicState: publicView(s),
    legalActions: seated && s.state ? legalActions(s.state) : [],
    effects: [],
  };
}

export function pushYourTurn(s: GomokuAdapterState): void {
  if (!s.state) return;
  for (const [ws, session] of s.host.sessions) {
    if (!session.playerId || !canMove(s, session.seat)) continue;
    const player = s.host.players.get(session.playerId);
    if (!player) continue;
    s.host.send(ws, "your_turn", {
      observation: observationFor(s, player),
      publicState: publicView(s),
    });
  }
}

export function gameOverBody(
  s: GomokuAdapterState,
  reason?: "five" | "draw" | "surrender" | "captures" | "board",
) {
  const resolved = reason ?? inferReason(s);
  return {
    winner: s.state?.winner ?? 0,
    winReason: resolved,
    winLine: s.state?.winLine ?? null,
  };
}

function inferReason(s: GomokuAdapterState): "five" | "draw" | "captures" | "board" {
  if (!s.state) return "draw";
  if (s.state.winner === 3) return "draw";
  if (s.state.rules === "series") {
    const n = s.state.winner === 1 || s.state.winner === 2 ? s.state.captures[s.state.winner - 1] : 0;
    return n >= s.state.capturesToWin ? "captures" : "board";
  }
  return "five";
}

export function undoEventBody(s: GomokuAdapterState) {
  const player = s.undoFrom ? s.host.players.get(s.undoFrom) : undefined;
  return {
    from: player ? youFrom(s, player) : s.undoFrom ? { playerId: s.undoFrom } : null,
  };
}

export function onSeated(
  s: GomokuAdapterState,
  ws: RoomSocket,
  player: PlayerRecord,
  info: { reclaimed: boolean },
): void {
  const reusedRoom =
    info.reclaimed ||
    s.configFrozen ||
    s.host.phase !== "lobby" ||
    s.state != null ||
    [...s.host.players.values()].some((p) => p.playerId !== player.playerId);
  s.host.send(ws, "joined", {
    game: s.host.gameSlug,
    roomCode: s.host.roomCode,
    roomId: `${s.host.gameSlug}:${s.host.roomCode}`,
    phase: s.host.phase,
    reclaimed: info.reclaimed,
    reusedRoom,
    you: youFrom(s, player),
  });
}

export function onReclaimSync(s: GomokuAdapterState, ws: RoomSocket, player: PlayerRecord): void {
  if (!s.state) return;
  s.host.send(ws, "start", {
    phase: s.host.phase,
    yourSeat: player.seat,
    config: publicConfig(s),
  });
  s.host.send(ws, "state", { publicState: publicView(s) });
  if (s.host.phase === "over" || isOver(s.state)) {
    s.host.send(ws, "game_over", gameOverBody(s));
    return;
  }
  if (s.undoFrom) {
    s.host.send(ws, "undo_requested", undoEventBody(s));
  }
  if (canMove(s, player.seat)) {
    s.host.send(ws, "your_turn", {
      observation: observationFor(s, player),
      publicState: publicView(s),
    });
  }
}

export function onSeatClaimed(): void {
  // The shell calls tryStartGame after a changed claim.
}
