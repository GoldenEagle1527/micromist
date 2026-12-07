import {
  boardSizeFromCounts,
  effectsFromAnimationFrames,
  readExplosionEffects,
} from "./observe";
import { asRecord, explosiveChessPlayUrl, readLegalActions, readYou } from "./mcp-session-parse";
import { notify, type McpSessionState, type ToolBody, type Wire } from "./mcp-session-state";

export function onRaw(s: McpSessionState, raw: string): void {
  if (raw === "ping" || raw === "pong") return;
  let msg: Wire;
  try {
    msg = JSON.parse(raw) as Wire;
  } catch {
    return;
  }
  if (!msg || typeof msg.type !== "string") return;
  apply(s, msg.type, asRecord(msg.payload));
  notify(s);
}

function apply(s: McpSessionState, type: string, payload: Record<string, unknown> | null): void {
  const body = payload ?? {};
  switch (type) {
    case "joined": {
      const you = asRecord(body.you);
      if (you) s.you = readYou(you);
      if (typeof body.phase === "string") s.phase = body.phase;
      if (typeof body.roomCode === "string" && body.roomCode) s.roomCode = body.roomCode;
      s.reclaimed = body.reclaimed === true;
      s.joined = true;
      break;
    }
    case "room": {
      if (typeof body.phase === "string") s.phase = body.phase;
      const config = asRecord(body.config);
      if (config && Object.keys(config).length > 0) s.rules = config;
      if (s.awaitingConfig) s.configAck = true;
      break;
    }
    case "start": {
      s.phase = typeof body.phase === "string" ? body.phase : "playing";
      const config = asRecord(body.config);
      if (config) s.rules = config;
      break;
    }
    case "your_turn": {
      const observation = asRecord(body.observation);
      if (observation) rememberObservation(s, observation);
      s.pendingEvent = observationBody(s, "your_turn");
      break;
    }
    case "observation": {
      const observation = asRecord(body.observation);
      if (observation) rememberObservation(s, observation);
      s.observeAck = true;
      break;
    }
    case "state": {
      if (Array.isArray(body.animationFrames)) {
        const counts = asRecord(body.fullState)?.counts;
        const fromCounts = boardSizeFromCounts(counts);
        const size = fromCounts || boardSize(s);
        s.effects = effectsFromAnimationFrames(body.animationFrames, size);
      }
      break;
    }
    case "move_applied": {
      if ("effects" in body) s.effects = readExplosionEffects(body.effects);
      const by = asRecord(body.by);
      const action = asRecord(body.action);
      const byId = typeof by?.playerId === "string" ? by.playerId : "";
      if (
        byId &&
        byId !== s.playerId &&
        action?.type === "move" &&
        typeof action.row === "number" &&
        typeof action.col === "number"
      ) {
        s.lastOpponentMove = { type: "move", row: action.row, col: action.col };
      }
      const ours =
        byId === s.playerId ||
        (s.awaitingMove && action?.row === s.sentRow && action?.col === s.sentCol);
      if (ours) {
        s.ourMoveAck = true;
        s.legalActions = [];
      }
      const publicState = asRecord(body.publicState);
      if (publicState) notePublicState(s, publicState);
      break;
    }
    case "game_over": {
      s.phase = "over";
      s.legalActions = [];
      const opponent = s.lastOpponentMove;
      s.lastOpponentMove = null;
      s.pendingEvent = {
        ok: true,
        event: "game_over",
        yourTurn: false,
        gameOver: true,
        board: s.publicStateSnap?.board ?? null,
        legalActions: [],
        rules: s.rules,
        publicState: s.publicStateSnap,
        you: s.you,
        phase: s.phase,
        roomCode: s.roomCode,
        winner: body.winner ?? null,
        winnerColor: body.winnerColor ?? null,
        winReason: typeof body.winReason === "string" ? body.winReason : "",
        lastOpponentMove: opponent,
        effects: s.effects,
        heldSocket: s.socketOpen,
      };
      break;
    }
    case "error": {
      s.lastError = typeof body.message === "string" ? body.message : "error";
      break;
    }
    case "room_closed": {
      s.roomClosed = true;
      s.pendingEvent = closedBody(s);
      break;
    }
    default:
      break;
  }
}

function rememberObservation(s: McpSessionState, observation: Record<string, unknown>): void {
  if (typeof observation.phase === "string") s.phase = observation.phase;
  const you = asRecord(observation.you);
  if (you) s.you = readYou(you);
  const publicState = asRecord(observation.publicState);
  if (publicState) notePublicState(s, publicState);
  s.legalActions = readLegalActions(observation.legalActions);
  if ("effects" in observation) s.effects = readExplosionEffects(observation.effects);
}

function boardSize(s: McpSessionState): number {
  const board = s.publicStateSnap?.board;
  if (Array.isArray(board) && board.length > 0) return board.length;
  const full = asRecord(s.publicStateSnap?.fullState);
  return boardSizeFromCounts(full?.counts);
}

function notePublicState(s: McpSessionState, publicState: Record<string, unknown>): void {
  s.publicStateSnap = publicState;
  const config = asRecord(publicState.config);
  if (config) s.rules = config;
}

export function observationBody(s: McpSessionState, event: "your_turn" | "state"): ToolBody {
  const legal = s.legalActions.map((action) => ({ ...action }));
  const opponent = s.lastOpponentMove;
  s.lastOpponentMove = null;
  return {
    ok: true,
    event,
    yourTurn: legal.length > 0,
    gameOver: s.phase === "over",
    board: s.publicStateSnap?.board ?? null,
    legalActions: legal,
    rules: s.rules,
    publicState: s.publicStateSnap,
    you: s.you,
    phase: s.phase,
    roomCode: s.roomCode,
    turn: s.publicStateSnap?.turn ?? null,
    lastOpponentMove: opponent,
    effects: s.effects,
    heldSocket: s.socketOpen,
  };
}

export function spectatorBody(s: McpSessionState): ToolBody {
  return {
    ok: true,
    event: "spectator",
    you: s.you,
    phase: s.phase,
    roomCode: s.roomCode,
    legalActions: [],
    yourTurn: false,
    heldSocket: s.socketOpen,
    playUrl: s.roomCode ? explosiveChessPlayUrl(s.origin, s.roomCode) : "",
  };
}

export function closedBody(s: McpSessionState): ToolBody {
  return {
    ok: true,
    event: "room_closed",
    roomCode: s.roomCode,
    phase: s.phase,
    heldSocket: false,
  };
}

export function takePending(s: McpSessionState): ToolBody | null {
  const event = s.pendingEvent;
  s.pendingEvent = null;
  return event;
}

export function alreadyConnected(s: McpSessionState): ToolBody {
  return {
    ok: false,
    event: "error",
    error: `Already connected to ${s.roomCode}. This MCP session holds one room socket.`,
    roomCode: s.roomCode,
    you: s.you,
    heldSocket: true,
  };
}
