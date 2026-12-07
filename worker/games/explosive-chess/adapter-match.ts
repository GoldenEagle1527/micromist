import {
  COLOR_BLUE,
  COLOR_RED,
  WIN_MODE_ANNIHILATION,
  createGame,
  type GameConfig,
  type PlayerColor,
} from "../../../shared/explosive-chess/engine";
import { effectsFromAnimationFrames } from "../../../shared/explosive-chess/observe";
import { isSeatedSeat } from "../../../shared/multiplayer";
import type { RoomSocket } from "../../multiplayer/adapter";
import { publicConfig, seatToColor, type ExplosiveAdapterState } from "./adapter-state";
import {
  gameOverBody,
  observationFor,
  pushStart,
  pushYourTurn,
} from "./adapter-view";

export function tryStartGame(s: ExplosiveAdapterState): void {
  if (s.host.phase !== "lobby") return;
  const seated = s.host.seatedPlayers({ connectedOnly: true });
  const red = seated.find((p) => p.seat === "red");
  const blue = seated.find((p) => p.seat === "blue");
  if (!red || !blue) return;

  const winParam = s.config.winMode === WIN_MODE_ANNIHILATION ? undefined : s.config.winParam;
  const gameConfig: GameConfig = {
    boardSize: s.config.boardSize,
    winMode: s.config.winMode,
    winParam,
  };
  s.game = createGame(gameConfig);
  s.lastEffects = [];
  s.host.setPhase("playing");
  for (const p of seated) {
    p.ready = false;
    p.rematch = false;
  }

  for (const [ws, session] of s.host.sessions) {
    if (!session.playerId) continue;
    const yourColor = session.seat === "red" || session.seat === "blue" ? session.seat : null;
    s.host.send(ws, "game_start", {
      config: publicConfig(s),
      yourColor,
    });
  }

  pushStart(s);
  s.host.broadcast("state", { fullState: s.game.getFullState() });
  pushYourTurn(s);
  s.host.broadcastRoom();
  void s.host.persist();
}

export function handleAct(s: ExplosiveAdapterState, ws: RoomSocket, payload: Record<string, unknown>): void {
  const action = actionRecord(payload);
  if (action.type === "move") {
    handleMove(s, ws, action);
    return;
  }
  if (action.type === "surrender") {
    handleSurrender(s, ws);
    return;
  }
  s.host.send(ws, "error", { message: "Unknown action" });
}

export function handleObserve(s: ExplosiveAdapterState, ws: RoomSocket): void {
  const session = s.host.requireJoined(ws);
  if (!session) return;
  const player = s.host.players.get(session.playerId);
  if (!player) {
    s.host.send(ws, "error", { message: "Join first" });
    return;
  }
  s.host.send(ws, "observation", { observation: observationFor(s, player) });
}

export function handleMove(s: ExplosiveAdapterState, ws: RoomSocket, payload: Record<string, unknown>): void {
  const session = s.host.requireJoined(ws);
  if (!session) return;
  const player = s.host.players.get(session.playerId);
  if (!player) {
    s.host.send(ws, "error", { message: "Join first" });
    return;
  }
  if (s.host.phase !== "playing" || !s.game) {
    s.host.send(ws, "error", { message: "Game not in progress" });
    return;
  }
  const color = seatToColor(session.seat);
  if (color === null) {
    s.host.send(ws, "error", { message: "Spectators cannot move" });
    return;
  }
  if (s.game.currentTurn !== color) {
    s.host.send(ws, "error", { message: "Not your turn" });
    return;
  }
  const row = payload.row;
  const col = payload.col;
  if (
    typeof row !== "number" ||
    typeof col !== "number" ||
    !Number.isInteger(row) ||
    !Number.isInteger(col) ||
    !s.game.isValidMove(row, col, color)
  ) {
    s.host.send(ws, "error", { message: "Invalid move" });
    return;
  }
  const result = s.game.makeMove(row, col, color);
  if (!result) {
    s.host.send(ws, "error", { message: "Move rejected" });
    return;
  }

  if (result.gameOver) s.host.setPhase("over");
  s.lastEffects = effectsFromAnimationFrames(result.animationFrames, s.game.boardSize);
  const view = observationFor(s, player);
  s.host.broadcast("state", {
    fullState: s.game.getFullState(),
    lastMove: { row, col },
    animationFrames: result.animationFrames,
  });
  s.host.broadcast("move_applied", {
    action: { type: "move", row, col },
    by: view.you,
    publicState: view.publicState,
    effects: s.lastEffects,
    gameOver: result.gameOver,
  });

  if (result.gameOver) {
    s.host.broadcast("game_over", gameOverBody(result.winner, result.winReason));
    s.host.broadcastRoom();
  } else {
    pushYourTurn(s);
  }
  void s.host.persist();
}

export function handleSurrender(s: ExplosiveAdapterState, ws: RoomSocket): void {
  const session = s.host.requireJoined(ws);
  if (!session) return;
  const player = s.host.players.get(session.playerId);
  if (!player) {
    s.host.send(ws, "error", { message: "Join first" });
    return;
  }
  if (s.host.phase !== "playing" || !s.game) {
    s.host.send(ws, "error", { message: "Game not in progress" });
    return;
  }
  const color = seatToColor(session.seat);
  if (color === null) {
    s.host.send(ws, "error", { message: "Spectators cannot surrender" });
    return;
  }
  const winner: PlayerColor = color === COLOR_RED ? COLOR_BLUE : COLOR_RED;
  s.game.forceGameOver(winner, "surrender");
  s.host.setPhase("over");
  const view = observationFor(s, player);
  s.host.broadcast("state", { fullState: s.game.getFullState() });
  s.host.broadcast("move_applied", {
    action: { type: "surrender" },
    by: view.you,
    publicState: view.publicState,
    gameOver: true,
  });
  s.host.broadcast("game_over", gameOverBody(winner, "surrender"));
  s.host.broadcastRoom();
  void s.host.persist();
}

export function handleRematch(s: ExplosiveAdapterState, ws: RoomSocket): void {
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
    s.game = null;
    s.lastEffects = [];
    s.host.setPhase("lobby");
    s.host.broadcastRoom();
    tryStartGame(s);
    return;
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
