import { generateRoomCode } from "../multiplayer";
import { explosiveChessWsUrl } from "./agent-guide";
import {
  alreadyConnected,
  closedBody,
  observationBody,
  onRaw,
  spectatorBody,
  takePending,
} from "./mcp-session-apply";
import { explosiveChessPlayUrl, parseMatchConfig } from "./mcp-session-parse";
import {
  ACK_TIMEOUT_MS,
  JOIN_TIMEOUT_MS,
  persistSeat,
  resetMatchView,
  runExclusive,
  waitFor,
  type McpSessionState,
  type RoomSocket,
  type ToolBody,
} from "./mcp-session-state";
import { attachSocket, closeSocket, sendWire } from "./mcp-session-socket";

export function closeSession(s: McpSessionState): void {
  closeSocket(s);
  s.memory = null;
  s.joined = false;
  s.onSeat?.(null);
}

export function createRoom(s: McpSessionState, args: Record<string, unknown>): Promise<ToolBody> {
  return runExclusive(s, async () => {
    if (s.socketOpen) {
      return alreadyConnected(s);
    }
    if (s.memory) {
      const requested = typeof args.roomCode === "string" ? args.roomCode.trim().toLowerCase() : "";
      if (requested && requested !== s.memory.roomCode) {
        return {
          ok: false,
          event: "error",
          error: `This session is in room ${s.memory.roomCode}.`,
          roomCode: s.memory.roomCode,
        };
      }
      return openSeat(s, {
        roomCode: s.memory.roomCode,
        playerId: s.memory.playerId,
        name: s.memory.name,
      });
    }
    const roomCode =
      typeof args.roomCode === "string" && args.roomCode.trim() ? args.roomCode : generateRoomCode(6);
    return openSeat(s, {
      roomCode,
      playerId: typeof args.playerId === "string" ? args.playerId : "",
      name: typeof args.name === "string" ? args.name : "Agent",
    });
  });
}

export function joinRoom(s: McpSessionState, args: Record<string, unknown>): Promise<ToolBody> {
  return runExclusive(s, async () => {
    if (s.socketOpen) return alreadyConnected(s);
    const roomCode = typeof args.roomCode === "string" ? args.roomCode : "";
    if (s.memory && roomCode.trim().toLowerCase() !== s.memory.roomCode) {
      return {
        ok: false,
        event: "error",
        error: `This session is in room ${s.memory.roomCode}.`,
        roomCode: s.memory.roomCode,
      };
    }
    return openSeat(s, {
      roomCode,
      playerId:
        typeof args.playerId === "string" && args.playerId.trim()
          ? args.playerId
          : (s.memory?.playerId ?? ""),
      name:
        typeof args.name === "string" && args.name.trim()
          ? args.name
          : (s.memory?.name ?? "Agent"),
    });
  });
}

export function setConfig(s: McpSessionState, args: Record<string, unknown>): Promise<ToolBody> {
  return runExclusive(s, async () => {
    const ready = await ensureSeat(s);
    if (!ready.ok) return ready;
    if (s.you?.role !== "host") {
      return { ok: false, event: "error", error: "Only host can set config", you: s.you };
    }
    if (s.phase !== "lobby") {
      return { ok: false, event: "error", error: "Config locked after start" };
    }
    if (s.configSent) {
      return { ok: false, event: "error", error: "set_config already sent", rules: s.rules };
    }
    const parsed = parseMatchConfig(args);
    if (typeof parsed === "string") return { ok: false, event: "error", error: parsed };
    s.lastError = null;
    s.awaitingConfig = true;
    s.configAck = false;
    sendWire(s, { type: "set_config", payload: parsed });
    await waitFor(s, () => s.configAck || s.lastError !== null, ACK_TIMEOUT_MS);
    s.awaitingConfig = false;
    if (s.lastError && !s.configAck) {
      const error = s.lastError;
      s.lastError = null;
      return { ok: false, event: "error", error };
    }
    if (!s.configAck) {
      return { ok: false, event: "error", error: "timed out waiting for room config" };
    }
    s.configSent = true;
    s.rules = parsed;
    persistSeat(s);
    return {
      ok: true,
      event: "config_set",
      rules: parsed,
      phase: s.phase,
      roomCode: s.roomCode,
      heldSocket: true,
    };
  });
}

export function waitForTurn(s: McpSessionState, timeoutMs: number): Promise<ToolBody> {
  return runExclusive(s, async () => {
    const ready = await ensureSeat(s);
    if (!ready.ok) return ready;
    if (s.you?.seat === "spectator") return spectatorBody(s);
    const pending = takePending(s);
    if (pending) return pending;
    if (s.roomClosed) return closedBody(s);
    await waitFor(s, () => s.pendingEvent !== null || s.roomClosed || !s.socketOpen, timeoutMs);
    const event = takePending(s);
    if (event) return event;
    if (s.roomClosed) return closedBody(s);
    if (!s.socketOpen) {
      return {
        ok: false,
        event: "error",
        error: "room socket closed",
        roomCode: s.roomCode,
        heldSocket: false,
      };
    }
    return {
      ok: true,
      event: "no_update",
      roomCode: s.roomCode,
      phase: s.phase,
      you: s.you,
      heldSocket: true,
    };
  });
}

export function takeTurn(s: McpSessionState, row: unknown, col: unknown): Promise<ToolBody> {
  return runExclusive(s, async () => {
    const ready = await ensureSeat(s);
    if (!ready.ok) return ready;
    if (s.phase === "over" || s.pendingEvent?.event === "game_over") {
      return takePending(s) ?? { ok: false, event: "error", error: "Game not in progress" };
    }
    if (typeof row !== "number" || typeof col !== "number" || !Number.isInteger(row) || !Number.isInteger(col)) {
      return {
        ok: false,
        event: "error",
        error: "row and col must be integers from legalActions",
        legalActions: s.legalActions.map((action) => ({ ...action })),
      };
    }
    if (!s.legalActions.some((action) => action.row === row && action.col === col)) {
      return {
        ok: false,
        event: "error",
        error: "row,col is not in the last legalActions",
        legalActions: s.legalActions.map((action) => ({ ...action })),
      };
    }
    if (s.pendingEvent?.event === "your_turn") s.pendingEvent = null;
    s.lastError = null;
    s.ourMoveAck = false;
    s.awaitingMove = true;
    s.sentRow = row;
    s.sentCol = col;
    sendWire(s, { type: "move", payload: { row, col } });
    await waitFor(
      s,
      () =>
        s.ourMoveAck ||
        s.lastError !== null ||
        s.pendingEvent?.event === "game_over" ||
        s.roomClosed,
      ACK_TIMEOUT_MS,
    );
    s.awaitingMove = false;
    if (s.lastError && !s.ourMoveAck) {
      const error = s.lastError;
      s.lastError = null;
      return {
        ok: false,
        event: "error",
        error,
        legalActions: s.legalActions.map((action) => ({ ...action })),
        roomCode: s.roomCode,
      };
    }
    if (!s.ourMoveAck && s.pendingEvent?.event !== "game_over") {
      return {
        ok: false,
        event: "error",
        error: "timed out waiting for the move to apply",
        legalActions: s.legalActions.map((action) => ({ ...action })),
      };
    }
    return {
      ok: true,
      event: "move_sent",
      row,
      col,
      roomCode: s.roomCode,
      phase: s.phase,
      heldSocket: s.socketOpen,
      gameOver: s.pendingEvent?.event === "game_over",
    };
  });
}

/** Debug snapshot. The play loop is wait_for_turn / take_turn. */
export function getState(s: McpSessionState): Promise<ToolBody> {
  return runExclusive(s, async () => {
    const ready = await ensureSeat(s);
    if (!ready.ok) return ready;
    s.lastError = null;
    s.observeAck = false;
    sendWire(s, { type: "observe", payload: {} });
    await waitFor(s, () => s.observeAck || s.lastError !== null, ACK_TIMEOUT_MS);
    if (s.lastError && !s.observeAck) {
      const error = s.lastError;
      s.lastError = null;
      return { ok: false, event: "error", error, debug: true };
    }
    const body = observationBody(s, "state");
    body.debug = true;
    return body;
  });
}

async function ensureSeat(s: McpSessionState): Promise<ToolBody> {
  if (s.socketOpen && s.joined) return { ok: true, event: "joined" };
  if (!s.memory) {
    return { ok: false, event: "error", error: "Not connected. Call create_room or join_room." };
  }
  return openSeat(s, {
    roomCode: s.memory.roomCode,
    playerId: s.memory.playerId,
    name: s.memory.name,
  });
}

async function openSeat(
  s: McpSessionState,
  input: { roomCode: string; playerId: string; name: string },
): Promise<ToolBody> {
  const code = input.roomCode.trim().toLowerCase();
  if (!/^[a-z0-9]+$/.test(code)) {
    return { ok: false, event: "error", error: "roomCode must be [a-z0-9]" };
  }
  const playerId = input.playerId.trim() || `agent-${generateRoomCode(8)}`;
  const name = input.name.trim().slice(0, 24) || "Agent";
  resetMatchView(s);
  s.roomCode = code;
  s.playerId = playerId;
  s.playerName = name;
  const url = explosiveChessWsUrl(s.origin, code);
  let socket: RoomSocket;
  try {
    socket = await s.dial(url);
  } catch (err) {
    return {
      ok: false,
      event: "error",
      error: err instanceof Error ? err.message : "websocket failed",
      roomCode: code,
    };
  }
  attachSocket(s, socket, (raw) => onRaw(s, raw));
  sendWire(s, {
    type: "join",
    payload: { playerId, name, kind: "agent", game: "explosive-chess" },
  });
  await waitFor(s, () => s.joined || s.lastError !== null || s.roomClosed, JOIN_TIMEOUT_MS);
  if (!s.joined) {
    const error = s.lastError ?? "timed out waiting for joined";
    s.lastError = null;
    closeSocket(s);
    return { ok: false, event: "error", error, roomCode: code };
  }
  persistSeat(s);
  if (s.you?.seat === "spectator") {
    return { ...spectatorBody(s), reclaimed: s.reclaimed, playUrl: explosiveChessPlayUrl(s.origin, code) };
  }
  return {
    ok: true,
    event: "joined",
    roomCode: code,
    playerId,
    name,
    you: s.you,
    phase: s.phase,
    reclaimed: s.reclaimed,
    playUrl: explosiveChessPlayUrl(s.origin, code),
    heldSocket: true,
    yourTurn: s.legalActions.length > 0,
  };
}
