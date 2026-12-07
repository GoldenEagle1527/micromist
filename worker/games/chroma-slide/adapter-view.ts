import { isWon } from "../../../shared/chroma-slide/engine";
import {
  buildChromaObservation,
  buildPublicState,
  type ChromaPublicState,
  type ChromaYou,
} from "../../../shared/chroma-slide/observe";
import { normalizePlayerKind, type Seat } from "../../../shared/multiplayer";
import type { RoomSocket } from "../../multiplayer/adapter";
import type { PlayerRecord } from "../../multiplayer/types";
import type { ChromaAdapterState } from "./adapter-state";

export function youFrom(s: ChromaAdapterState, player: PlayerRecord): ChromaYou {
  return {
    playerId: player.playerId,
    name: player.name,
    seat: player.seat,
    role: player.role,
    kind: normalizePlayerKind(player.kind),
    color: null,
    canConfig: s.host.hostId === player.playerId,
  };
}

export function observationFor(s: ChromaAdapterState, player: PlayerRecord) {
  return buildChromaObservation({
    phase: s.host.phase,
    you: youFrom(s, player),
    preset: s.config.preset,
    seed: s.config.seed,
    puzzle: s.puzzle,
  });
}

export function publicView(s: ChromaAdapterState): ChromaPublicState {
  return buildPublicState(s.config.preset, s.config.seed, s.puzzle, s.host.phase);
}

export function canMove(s: ChromaAdapterState, seat: Seat): boolean {
  return s.host.phase === "playing" && !!s.puzzle && !isWon(s.puzzle) && seat === "player";
}

export function pushYourTurn(s: ChromaAdapterState): void {
  for (const [ws, session] of s.host.sessions) {
    if (!session.playerId || !canMove(s, session.seat)) continue;
    const player = s.host.players.get(session.playerId);
    if (!player) continue;
    s.host.send(ws, "your_turn", { observation: observationFor(s, player) });
  }
}

export function gameOverBody(s: ChromaAdapterState) {
  return {
    winner: "player",
    winnerColor: null,
    winReason: "solved",
    steps: s.puzzle?.steps ?? 0,
    preset: s.puzzle?.preset ?? s.config.preset,
  };
}

export function onSeated(
  s: ChromaAdapterState,
  ws: RoomSocket,
  player: PlayerRecord,
  info: { reclaimed: boolean },
): void {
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
}

export function onReclaimSync(s: ChromaAdapterState, ws: RoomSocket, player: PlayerRecord): void {
  if (!s.puzzle) return;
  const observation = observationFor(s, player);
  s.host.send(ws, "state", { publicState: observation.publicState });
  s.host.send(ws, "observation", { observation });
  if (s.host.phase === "over" || observation.publicState.won) {
    s.host.send(ws, "game_over", gameOverBody(s));
    return;
  }
  if (canMove(s, player.seat)) {
    s.host.send(ws, "your_turn", { observation });
  }
}

export function onSeatClaimed(): void {
  // The shell calls tryStartGame after a changed claim.
}
