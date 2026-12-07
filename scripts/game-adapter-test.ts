/**
 * Characterization tests for per-game GameRoomAdapter factories.
 * Freeze lobby config, start seats, one legal/illegal act, and hydrate.
 * Run: npm run test:adapter
 */
import { createChromaSlideAdapter } from "../worker/games/chroma-slide/adapter";
import { createExplosiveChessAdapter } from "../worker/games/explosive-chess/adapter";
import { createGomokuAdapter } from "../worker/games/gomoku/adapter";
import type { RoomHost } from "../worker/multiplayer/adapter";
import type { PlayerRecord, RoomSocket, SessionAttachment } from "../worker/multiplayer/types";
import { isSeatedSeat, type Phase } from "../shared/multiplayer";
import { createChecker } from "./lib/checks";

const c = createChecker();

type Sent = { type: string; payload: Record<string, unknown> };

function sock(): RoomSocket & { frames: Sent[] } {
  const frames: Sent[] = [];
  return {
    frames,
    send(data: string) {
      frames.push(JSON.parse(data) as Sent);
    },
    serializeAttachment() {
      /* test double */
    },
  };
}

function person(
  partial: Pick<PlayerRecord, "playerId" | "seat" | "role"> & Partial<PlayerRecord>,
): PlayerRecord {
  return {
    name: partial.playerId,
    ready: false,
    rematch: false,
    connected: true,
    kind: "human",
    ...partial,
  };
}

function harness(gameSlug: string) {
  let phase: Phase = "lobby";
  const players = new Map<string, PlayerRecord>();
  const sessions = new Map<RoomSocket, SessionAttachment>();
  const roomFrames: Sent[] = [];
  const host: RoomHost = {
    get phase() {
      return phase;
    },
    setPhase(next: Phase) {
      phase = next;
    },
    players,
    sessions,
    hostId: null,
    gameSlug,
    roomCode: "abc123",
    send(ws, type, payload) {
      ws.send(JSON.stringify({ type, payload }));
    },
    broadcast(type, payload) {
      for (const socket of sessions.keys()) host.send(socket, type, payload);
    },
    broadcastRoom() {
      roomFrames.push({ type: "room", payload: { phase } });
    },
    seatedPlayers(opts) {
      return [...players.values()].filter(
        (p) => isSeatedSeat(p.seat) && (!opts?.connectedOnly || p.connected),
      );
    },
    requireJoined(ws) {
      return sessions.get(ws) ?? null;
    },
    refreshAttachmentSeat(playerId, seat, role) {
      for (const session of sessions.values()) {
        if (session.playerId === playerId) {
          session.seat = seat;
          if (role) session.role = role;
        }
      }
    },
    async persist() {
      /* no-op */
    },
  };
  return {
    host,
    roomFrames,
    sit(player: PlayerRecord, ws: RoomSocket) {
      players.set(player.playerId, player);
      sessions.set(ws, {
        playerId: player.playerId,
        seat: player.seat,
        role: player.role,
        name: player.name,
        kind: player.kind,
      });
    },
    framesOf(ws: RoomSocket & { frames: Sent[] }) {
      return ws.frames;
    },
  };
}

function lastOf(frames: Sent[], type: string): Sent | undefined {
  return [...frames].reverse().find((row) => row.type === type);
}

c.section("gomoku");
{
  const room = harness("gomoku");
  const adapter = createGomokuAdapter(room.host);
  const redWs = sock();
  const blueWs = sock();
  const red = person({ playerId: "red-1", seat: "red", role: "host" });
  const blue = person({ playerId: "blue-1", seat: "blue", role: "player" });
  room.host.hostId = red.playerId;
  room.sit(red, redWs);
  adapter.tryStartGame();
  c.check(room.host.phase === "lobby", "one seated color does not start");

  room.sit(blue, blueWs);
  const locked = adapter.onSetConfig(redWs, room.host.sessions.get(redWs)!, {
    rules: "series",
    capturesToWin: 5,
  });
  c.check(locked && adapter.getPublicConfig().rules === "series", "lobby set_config applies series");
  c.check(adapter.getPublicConfig().capturesToWin === 5, "lobby set_config applies capturesToWin");
  const again = adapter.onSetConfig(redWs, room.host.sessions.get(redWs)!, { rules: "classic" });
  c.check(again && lastOf(redWs.frames, "error")?.payload.message === "Config locked after the match starts", "second set_config is locked");

  adapter.tryStartGame();
  c.check(room.host.phase === "playing", "red and blue online start the match");
  const turn = lastOf(redWs.frames, "your_turn");
  const obs = turn?.payload.observation as { legalActions?: unknown[]; you?: { canConfig?: boolean } } | undefined;
  c.check(Array.isArray(obs?.legalActions) && (obs?.legalActions.length ?? 0) > 0, "black your_turn lists legalActions");
  c.check(obs?.you?.canConfig === true, "host observation canConfig follows hostId");

  adapter.onMessage(redWs, "move", { row: 7, col: 7 });
  c.check(lastOf(redWs.frames, "move_applied")?.payload.gameOver === false, "center placement is applied");

  blueWs.frames.length = 0;
  adapter.onMessage(blueWs, "move", { row: 99, col: 99 });
  c.check(lastOf(blueWs.frames, "error")?.payload.message === "Invalid move", "out of bounds is rejected");

  redWs.frames.length = 0;
  adapter.onMessage(redWs, "undo_request", {});
  c.check(lastOf(redWs.frames, "undo_requested") != null, "undo_request broadcasts undo_requested");

  const blob = adapter.serialize();
  const restoredRoom = harness("gomoku");
  const restored = createGomokuAdapter(restoredRoom.host);
  restored.hydrate(blob);
  const againBlob = restored.serialize() as { history?: unknown[]; config?: { rules?: string } };
  c.check(againBlob.config?.rules === "series", "hydrate keeps frozen series rules");
  c.check(Array.isArray(againBlob.history) && againBlob.history.length === 1, "hydrate keeps move history");
}

c.section("explosive-chess");
{
  const room = harness("explosive-chess");
  const adapter = createExplosiveChessAdapter(room.host);
  const redWs = sock();
  const blueWs = sock();
  const red = person({ playerId: "red-1", seat: "red", role: "host" });
  const blue = person({ playerId: "blue-1", seat: "blue", role: "player" });
  room.host.hostId = red.playerId;
  room.sit(red, redWs);
  adapter.tryStartGame();
  c.check(room.host.phase === "lobby", "explosive-chess waits for both colors");

  const configured = adapter.onSetConfig(redWs, room.host.sessions.get(redWs)!, { boardSize: 11 });
  c.check(configured && adapter.getPublicConfig().boardSize === 11, "lobby set_config applies boardSize");
  adapter.onSetConfig(redWs, room.host.sessions.get(redWs)!, { boardSize: 9 });
  c.check(lastOf(redWs.frames, "error")?.payload.message === "Config locked after room create", "config locks after first set_config");

  room.sit(blue, blueWs);
  adapter.tryStartGame();
  c.check(room.host.phase === "playing", "both colors start explosive-chess");

  adapter.onMessage(redWs, "observe", {});
  const observation = lastOf(redWs.frames, "observation")?.payload.observation as {
    you?: { canConfig?: boolean };
  };
  c.check(observation?.you?.canConfig === true, "explosive observation canConfig follows hostId");

  adapter.onMessage(redWs, "move", { row: 0, col: 0 });
  c.check(lastOf(redWs.frames, "move_applied")?.payload.gameOver === false, "opening placement is applied");
  blueWs.frames.length = 0;
  adapter.onMessage(blueWs, "move", { row: -1, col: 0 });
  c.check(lastOf(blueWs.frames, "error")?.payload.message === "Invalid move", "illegal placement is rejected");

  const blob = adapter.serialize() as { fullState?: unknown; config?: { boardSize?: number } };
  const restored = createExplosiveChessAdapter(harness("explosive-chess").host);
  restored.hydrate(blob);
  const again = restored.serialize() as { fullState?: unknown; config?: { boardSize?: number } };
  c.check(again.config?.boardSize === 11, "hydrate keeps boardSize");
  c.check(again.fullState != null, "hydrate keeps the live board");
}

c.section("chroma-slide");
{
  const room = harness("chroma-slide");
  const adapter = createChromaSlideAdapter(room.host);
  c.check(adapter.playSeats?.join() === "player", "one solver seat");
  const ws = sock();
  const solver = person({ playerId: "p1", seat: "spectator", role: "spectator" });
  room.host.hostId = solver.playerId;
  room.sit(solver, ws);
  adapter.tryStartGame();
  c.check(room.host.phase === "lobby", "spectator does not start the puzzle");

  const configured = adapter.onSetConfig(ws, room.host.sessions.get(ws)!, { preset: "easy", seed: 7 });
  c.check(configured && adapter.getPublicConfig().seed === 7, "lobby set_config applies seed");
  adapter.onSetConfig(ws, room.host.sessions.get(ws)!, { seed: 8 });
  c.check(lastOf(ws.frames, "error")?.payload.message === "Config locked after room create", "chroma config locks after create");

  solver.seat = "player";
  solver.role = "host";
  room.host.sessions.get(ws)!.seat = "player";
  adapter.tryStartGame();
  c.check(room.host.phase === "playing", "player seat starts the puzzle");

  const turn = lastOf(ws.frames, "your_turn");
  const obs = turn?.payload.observation as { legalActions?: Array<{ row: number; col: number }> } | undefined;
  const first = obs?.legalActions?.[0];
  c.check(first != null, "your_turn lists a legal slide");
  const listed = new Set((obs?.legalActions ?? []).map((action) => `${action.row},${action.col}`));
  let illegal = { row: 0, col: 0 };
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 6; col++) {
      if (!listed.has(`${row},${col}`)) illegal = { row, col };
    }
  }
  ws.frames.length = 0;
  adapter.onMessage(ws, "move", illegal);
  c.check(lastOf(ws.frames, "error")?.payload.message === "Invalid move", "a cell off the empty line is rejected");
  adapter.onMessage(ws, "move", { row: first!.row, col: first!.col });
  c.check(lastOf(ws.frames, "move_applied")?.payload.gameOver === false, "a legal slide is applied");

  const blob = adapter.serialize() as { config?: { seed?: number }; puzzle?: { steps?: number } };
  const restored = createChromaSlideAdapter(harness("chroma-slide").host);
  restored.hydrate(blob);
  const again = restored.serialize() as { config?: { seed?: number }; puzzle?: { steps?: number } };
  c.check(again.config?.seed === 7, "hydrate keeps the seed");
  c.check(again.puzzle?.steps === 1, "hydrate keeps the solved step count");
}

c.finish();
