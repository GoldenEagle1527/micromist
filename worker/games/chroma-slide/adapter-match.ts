import { clickMove, isLegalClick, isWon, newPuzzleWithSeed, rcToIndex } from "../../../shared/chroma-slide/engine";
import type { RoomSocket } from "../../multiplayer/adapter";
import { freshSeed, publicConfig, type ChromaAdapterState } from "./adapter-state";
import { gameOverBody, observationFor, publicView, pushYourTurn, youFrom } from "./adapter-view";

export function tryStartGame(s: ChromaAdapterState): void {
  if (s.host.phase !== "lobby" || s.puzzle) return;
  const seated = s.host.seatedPlayers({ connectedOnly: true });
  const solver = seated.find((p) => p.seat === "player");
  if (!solver) return;

  if (s.config.seed == null) s.config.seed = freshSeed();
  s.configFrozen = true;
  s.puzzle = newPuzzleWithSeed(s.config.preset, s.config.seed);
  s.host.setPhase("playing");
  for (const p of seated) {
    p.ready = false;
    p.rematch = false;
  }

  const view = publicView(s);
  s.host.broadcast("start", {
    phase: "playing",
    config: publicConfig(s),
    yourSeat: "player",
  });
  s.host.broadcast("state", { publicState: view });
  pushYourTurn(s);
  s.host.broadcastRoom();
  void s.host.persist();
}

export function handleAct(s: ChromaAdapterState, ws: RoomSocket, payload: Record<string, unknown>): void {
  const action = actionRecord(payload);
  if (action.type === "move") {
    handleMove(s, ws, action);
    return;
  }
  s.host.send(ws, "error", { message: "Unknown action" });
}

export function handleObserve(s: ChromaAdapterState, ws: RoomSocket): void {
  const session = s.host.requireJoined(ws);
  if (!session) return;
  const player = s.host.players.get(session.playerId);
  if (!player) {
    s.host.send(ws, "error", { message: "Join first" });
    return;
  }
  s.host.send(ws, "observation", { observation: observationFor(s, player) });
}

export function handleMove(s: ChromaAdapterState, ws: RoomSocket, payload: Record<string, unknown>): void {
  const session = s.host.requireJoined(ws);
  if (!session) return;
  const player = s.host.players.get(session.playerId);
  if (!player) {
    s.host.send(ws, "error", { message: "Join first" });
    return;
  }
  if (s.host.phase !== "playing" || !s.puzzle) {
    s.host.send(ws, "error", { message: "Game not in progress" });
    return;
  }
  if (session.seat !== "player") {
    s.host.send(ws, "error", { message: "Spectators cannot move" });
    return;
  }
  const row = payload.row;
  const col = payload.col;
  if (
    typeof row !== "number" ||
    typeof col !== "number" ||
    !Number.isInteger(row) ||
    !Number.isInteger(col)
  ) {
    s.host.send(ws, "error", { message: "Invalid move" });
    return;
  }
  const index = rcToIndex(row, col, s.puzzle.size);
  if (!isLegalClick(s.puzzle, index)) {
    s.host.send(ws, "error", { message: "Invalid move" });
    return;
  }
  const next = clickMove(s.puzzle, index);
  if (next === s.puzzle) {
    s.host.send(ws, "error", { message: "Move rejected" });
    return;
  }
  s.puzzle = next;
  const solved = isWon(s.puzzle);
  if (solved) s.host.setPhase("over");
  const view = publicView(s);
  const you = youFrom(s, player);
  s.host.broadcast("state", { publicState: view });
  s.host.broadcast("move_applied", {
    action: { type: "move", row, col, index },
    by: you,
    publicState: view,
    effects: [],
    gameOver: solved,
  });
  if (solved) {
    s.host.broadcast("game_over", gameOverBody(s));
  } else {
    pushYourTurn(s);
  }
  s.host.broadcastRoom();
  void s.host.persist();
}

function actionRecord(payload: Record<string, unknown>): Record<string, unknown> {
  const nested = payload.action;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    return nested as Record<string, unknown>;
  }
  return payload;
}
