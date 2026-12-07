import { COLOR_RED, type Winner } from "../../../shared/explosive-chess/engine";
import {
  buildExplosiveObservation,
  winnerColorName,
  type ExplosiveObservation,
  type ExplosiveYou,
} from "../../../shared/explosive-chess/observe";
import { isSeatedSeat, normalizePlayerKind, type Seat } from "../../../shared/multiplayer";
import type { RoomSocket } from "../../multiplayer/adapter";
import type { PlayerRecord } from "../../multiplayer/types";
import { publicConfig, type ExplosiveAdapterState } from "./adapter-state";

export function youFrom(s: ExplosiveAdapterState, player: PlayerRecord): ExplosiveYou {
  const color = player.seat === "red" || player.seat === "blue" ? player.seat : null;
  return {
    playerId: player.playerId,
    name: player.name,
    seat: player.seat,
    role: player.role,
    kind: normalizePlayerKind(player.kind),
    color,
    canConfig: s.host.hostId === player.playerId,
  };
}

export function observationFor(s: ExplosiveAdapterState, player: PlayerRecord): ExplosiveObservation {
  return buildExplosiveObservation({
    phase: s.host.phase,
    you: youFrom(s, player),
    config: s.config,
    game: s.game,
    effects: s.lastEffects,
  });
}

export function canMove(s: ExplosiveAdapterState, seat: Seat): boolean {
  if (s.host.phase !== "playing" || !s.game || s.game.gameOver) return false;
  const turn = s.game.currentTurn === COLOR_RED ? "red" : "blue";
  return seat === turn;
}

export function pushStart(s: ExplosiveAdapterState): void {
  for (const [ws, session] of s.host.sessions) {
    if (!session.playerId) continue;
    const yourColor = session.seat === "red" || session.seat === "blue" ? session.seat : null;
    s.host.send(ws, "start", {
      phase: "playing",
      config: publicConfig(s),
      yourColor,
      firstColor: "red",
    });
  }
}

export function pushYourTurn(s: ExplosiveAdapterState): void {
  for (const [ws, session] of s.host.sessions) {
    if (!session.playerId || !canMove(s, session.seat)) continue;
    const player = s.host.players.get(session.playerId);
    if (!player) continue;
    s.host.send(ws, "your_turn", { observation: observationFor(s, player) });
  }
}

export function gameOverBody(winner: Winner, winReason: string) {
  return {
    winner,
    winnerColor: winnerColorName(winner),
    winReason,
  };
}

export function notifyOpponents(
  s: ExplosiveAdapterState,
  ws: RoomSocket,
  player: PlayerRecord,
  reclaimed: boolean,
): void {
  if (!isSeatedSeat(player.seat)) return;
  const body = {
    playerId: player.playerId,
    name: player.name,
    seat: player.seat,
    role: player.role,
    kind: normalizePlayerKind(player.kind),
    reclaimed,
  };
  for (const [sock, session] of s.host.sessions) {
    if (sock === ws || !session.playerId || session.playerId === player.playerId) continue;
    s.host.send(sock, "opponent_joined", body);
  }
}

export function onSeated(
  s: ExplosiveAdapterState,
  ws: RoomSocket,
  player: PlayerRecord,
  info: { reclaimed: boolean },
): void {
  // create_room on a code that already has someone, a frozen config, or a
  // match in progress is not a fresh room. The client prints reusedRoom.
  const reusedRoom =
    info.reclaimed ||
    s.configFrozen ||
    s.host.phase !== "lobby" ||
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
  notifyOpponents(s, ws, player, info.reclaimed);
}

export function onReclaimSync(s: ExplosiveAdapterState, ws: RoomSocket, player: PlayerRecord): void {
  if (!s.game) return;
  const yourColor = player.seat === "red" || player.seat === "blue" ? player.seat : null;
  s.host.send(ws, "game_start", {
    config: publicConfig(s),
    yourColor,
  });
  s.host.send(ws, "state", { fullState: s.game.getFullState() });
  const observation = observationFor(s, player);
  s.host.send(ws, "observation", { observation });
  if (s.host.phase === "over") {
    s.host.send(ws, "game_over", gameOverBody(s.game.winner, s.game.winReason));
    return;
  }
  if (canMove(s, player.seat)) {
    s.host.send(ws, "your_turn", { observation });
  }
}

export function onSeatClaimed(
  s: ExplosiveAdapterState,
  ws: RoomSocket,
  player: PlayerRecord,
  info: { changed: boolean },
): void {
  if (!info.changed || !isSeatedSeat(player.seat)) return;
  notifyOpponents(s, ws, player, false);
}
