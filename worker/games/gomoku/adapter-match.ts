import {
  cloneState,
  emptyState,
  idx,
  inBounds,
  isOver,
  play,
  resign,
} from "../../../shared/gomoku/engine";
import { isSeatedSeat } from "../../../shared/multiplayer";
import type { RoomSocket } from "../../multiplayer/adapter";
import type { PlayerRecord } from "../../multiplayer/types";
import { publicConfig, resetMatch, seatToPlayer, type GomokuAdapterState } from "./adapter-state";
import {
  gameOverBody,
  publicView,
  pushYourTurn,
  undoEventBody,
  youFrom,
} from "./adapter-view";

export function tryStartGame(s: GomokuAdapterState): void {
  if (s.host.phase !== "lobby") return;
  const seated = s.host.seatedPlayers({ connectedOnly: true });
  const black = seated.find((p) => p.seat === "red");
  const white = seated.find((p) => p.seat === "blue");
  if (!black || !white) return;

  s.configFrozen = true;
  resetMatch(s);
  s.state = emptyState(s.config);
  s.host.setPhase("playing");
  for (const p of seated) {
    p.ready = false;
    p.rematch = false;
  }
  s.host.broadcast("start", {
    phase: "playing",
    config: publicConfig(s),
  });
  s.host.broadcast("state", { publicState: publicView(s) });
  pushYourTurn(s);
  s.host.broadcastRoom();
  void s.host.persist();
}

export function handleMove(s: GomokuAdapterState, ws: RoomSocket, payload: Record<string, unknown>): void {
  const session = s.host.requireJoined(ws);
  if (!session) return;
  const player = s.host.players.get(session.playerId);
  if (!player) {
    s.host.send(ws, "error", { message: "Join first" });
    return;
  }
  if (s.host.phase !== "playing" || !s.state || isOver(s.state)) {
    s.host.send(ws, "error", { message: "Game not in progress" });
    return;
  }
  const color = seatToPlayer(session.seat);
  if (color === null) {
    s.host.send(ws, "error", { message: "Spectators cannot move" });
    return;
  }
  if (s.state.turn !== color) {
    s.host.send(ws, "error", { message: "Not your turn" });
    return;
  }
  const size = s.state.size;
  let index = -1;
  if (typeof payload.index === "number" && Number.isInteger(payload.index)) {
    index = payload.index;
  } else if (
    typeof payload.row === "number" &&
    typeof payload.col === "number" &&
    Number.isInteger(payload.row) &&
    Number.isInteger(payload.col)
  ) {
    if (!inBounds(payload.row, payload.col, size)) {
      s.host.send(ws, "error", { message: "Invalid move" });
      return;
    }
    index = idx(payload.row, payload.col, size);
  }
  const next = play(s.state, index);
  if (!next) {
    s.host.send(ws, "error", { message: "Invalid move" });
    return;
  }
  clearUndoRequest(s, "move");
  s.history.push(cloneState(s.state));
  s.state = next;
  if (isOver(s.state)) s.host.setPhase("over");
  const view = publicView(s);
  s.host.broadcast("state", { publicState: view });
  s.host.broadcast("move_applied", {
    action: { type: "move", index, row: Math.floor(index / size), col: index % size },
    by: youFrom(s, player),
    publicState: view,
    gameOver: isOver(s.state),
  });
  if (isOver(s.state)) {
    s.host.broadcast("game_over", gameOverBody(s));
  } else {
    pushYourTurn(s);
  }
  s.host.broadcastRoom();
  void s.host.persist();
}

export function handleSurrender(s: GomokuAdapterState, ws: RoomSocket): void {
  const session = s.host.requireJoined(ws);
  if (!session) return;
  const player = s.host.players.get(session.playerId);
  if (!player) {
    s.host.send(ws, "error", { message: "Join first" });
    return;
  }
  if (s.host.phase !== "playing" || !s.state || isOver(s.state)) {
    s.host.send(ws, "error", { message: "Game not in progress" });
    return;
  }
  const color = seatToPlayer(session.seat);
  if (color === null) {
    s.host.send(ws, "error", { message: "Spectators cannot resign" });
    return;
  }
  clearUndoRequest(s, "cancelled");
  s.state = resign(s.state, color);
  s.host.setPhase("over");
  const view = publicView(s);
  s.host.broadcast("state", { publicState: view });
  s.host.broadcast("game_over", gameOverBody(s, "surrender"));
  s.host.broadcastRoom();
  void s.host.persist();
}

export function handleRematch(s: GomokuAdapterState, ws: RoomSocket): void {
  const session = s.host.requireJoined(ws);
  if (!session) return;
  if (s.host.phase !== "over") {
    s.host.send(ws, "error", { message: "Rematch only after game over" });
    return;
  }
  if (!isSeatedSeat(session.seat)) {
    s.host.send(ws, "error", { message: "Spectators cannot rematch" });
    return;
  }
  const player = s.host.players.get(session.playerId);
  if (!player) return;
  player.rematch = true;

  const seated = s.host.seatedPlayers({ connectedOnly: true });
  if (seated.length >= 2 && seated.every((p) => p.rematch)) {
    for (const p of seated) {
      p.rematch = false;
      p.ready = false;
    }
    resetMatch(s);
    s.host.setPhase("lobby");
    s.host.broadcastRoom();
    tryStartGame(s);
    return;
  }
  s.host.broadcastRoom();
  void s.host.persist();
}

export function handleUndoRequest(s: GomokuAdapterState, ws: RoomSocket): void {
  const session = s.host.requireJoined(ws);
  if (!session) return;
  const player = s.host.players.get(session.playerId);
  if (!player) {
    s.host.send(ws, "error", { message: "Join first" });
    return;
  }
  if (s.host.phase !== "playing" || !s.state || isOver(s.state)) {
    s.host.send(ws, "error", { message: "Game not in progress" });
    return;
  }
  if (seatToPlayer(session.seat) === null) {
    s.host.send(ws, "error", { message: "Spectators cannot undo" });
    return;
  }
  if (s.history.length === 0) {
    s.host.send(ws, "error", { message: "Nothing to undo" });
    return;
  }
  if (s.undoFrom === session.playerId) {
    s.host.send(ws, "error", { message: "Undo already requested" });
    return;
  }
  if (s.undoFrom) {
    s.host.send(ws, "error", { message: "Answer the pending undo first" });
    return;
  }
  s.undoFrom = session.playerId;
  s.host.broadcast("undo_requested", undoEventBody(s));
  s.host.broadcastRoom();
  void s.host.persist();
}

export function handleUndoRespond(
  s: GomokuAdapterState,
  ws: RoomSocket,
  payload: Record<string, unknown>,
): void {
  const session = s.host.requireJoined(ws);
  if (!session) return;
  const player = s.host.players.get(session.playerId);
  if (!player) {
    s.host.send(ws, "error", { message: "Join first" });
    return;
  }
  if (!s.undoFrom) {
    s.host.send(ws, "error", { message: "No pending undo" });
    return;
  }
  if (s.host.phase !== "playing" || !s.state || isOver(s.state)) {
    s.host.send(ws, "error", { message: "Game not in progress" });
    return;
  }
  if (seatToPlayer(session.seat) === null) {
    s.host.send(ws, "error", { message: "Spectators cannot undo" });
    return;
  }
  const accept = payload.accept === true;
  if (accept) {
    if (session.playerId === s.undoFrom) {
      s.host.send(ws, "error", { message: "Only the opponent can accept undo" });
      return;
    }
    applyUndo(s, player);
    return;
  }
  if (session.playerId !== s.undoFrom && session.playerId !== opponentId(s, s.undoFrom)) {
    s.host.send(ws, "error", { message: "Not part of this undo request" });
    return;
  }
  const reason = session.playerId === s.undoFrom ? "cancelled" : "rejected";
  clearUndoRequest(s, reason);
  s.host.broadcastRoom();
  void s.host.persist();
}

function applyUndo(s: GomokuAdapterState, by: PlayerRecord) {
  const prev = s.history.pop();
  if (!prev) {
    clearUndoRequest(s, "cancelled");
    s.host.broadcastRoom();
    void s.host.persist();
    return;
  }
  const from = undoEventBody(s);
  s.undoFrom = null;
  s.state = prev;
  const view = publicView(s);
  s.host.broadcast("undo_resolved", {
    accepted: true,
    reason: "accepted",
    ...from,
    by: youFrom(s, by),
    publicState: view,
  });
  s.host.broadcast("state", { publicState: view, undoRequest: null });
  pushYourTurn(s);
  s.host.broadcastRoom();
  void s.host.persist();
}

function clearUndoRequest(s: GomokuAdapterState, reason: "rejected" | "cancelled" | "move") {
  if (!s.undoFrom) return;
  const body = { ...undoEventBody(s), accepted: false, reason };
  s.undoFrom = null;
  s.host.broadcast("undo_resolved", body);
}

function opponentId(s: GomokuAdapterState, playerId: string): string | null {
  const seated = s.host.seatedPlayers();
  const other = seated.find((p) => p.playerId !== playerId);
  return other?.playerId ?? null;
}
