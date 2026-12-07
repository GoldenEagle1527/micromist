import { CliError } from "./errors.mjs";
import { validSeat, httpOriginFrom, humanPlayUrl } from "./cli.mjs";

export const RECONNECT_HINT =  "Reconnect with the same --player-id and claim the same seat.";

export function blankState(args) {
  return {
    roomCode: args.code || null,
    you: null,
    turn: null,
    legalActions: [],
    lastOpponentMove: null,
    board: null,
    effects: [],
    phase: null,
    reclaimed: null,
    reusedRoom: false,
    game: args.game || null,
    playUrl: humanPlayUrl(httpOriginFrom(args), args.game, args.code),
    result: null,
    moveMark: 0,
    awaitingAck: false,
    lastEvent: null,
    errorText: null,
    recoverable: false,
    hint: null,
    fatal: false,
  };
}

export function applyPublic(state, publicState) {
  if (!publicState || typeof publicState !== "object") return;
  state.publicState = publicState;
  if ("turn" in publicState) state.turn = publicState.turn ?? null;
  if ("board" in publicState) state.board = publicState.board;
  if ("steps" in publicState) state.steps = publicState.steps;
  if ("empty" in publicState) state.empty = publicState.empty;
  if ("won" in publicState) state.won = publicState.won === true;
  const config = publicState.config;
  if (config && typeof config === "object" && typeof config.preset === "string") state.preset = config.preset;
}

export function boardSizeOf(state, payload) {
  const board = state.board;
  if (Array.isArray(board) && board.length > 0) return board.length;
  const counts = payload && payload.fullState && payload.fullState.counts;
  if (Array.isArray(counts) && counts.length > 0) {
    const size = Math.round(Math.sqrt(counts.length));
    if (size * size === counts.length) return size;
  }
  const pubBoard = payload && payload.publicState && payload.publicState.board;
  if (Array.isArray(pubBoard) && pubBoard.length > 0) return pubBoard.length;
  return 0;
}

export function coordFromIndex(index, boardSize) {
  if (!Number.isInteger(index) || boardSize <= 0) return null;
  if (index < 0 || index >= boardSize * boardSize) return null;
  return { row: Math.floor(index / boardSize), col: index % boardSize };
}

export function effectsFromFrames(frames, boardSize) {
  if (!Array.isArray(frames) || boardSize <= 0) return [];
  const effects = [];
  for (const frame of frames) {
    if (!frame || typeof frame !== "object") continue;
    const exploded = coordFromIndex(frame.explodedCell, boardSize);
    if (!exploded) continue;
    const spread = [];
    const affected = Array.isArray(frame.affectedCells) ? frame.affectedCells : [];
    for (const idx of affected) {
      const cell = coordFromIndex(idx, boardSize);
      if (cell) spread.push(cell);
    }
    effects.push({ exploded, spread });
  }
  return effects;
}

export function applyEffects(state, effects) {
  if (Array.isArray(effects)) state.effects = effects;
}

export function applyObservation(state, obs) {
  if (!obs || typeof obs !== "object") return;
  if (obs.you && typeof obs.you === "object") state.you = obs.you;
  if (typeof obs.phase === "string") state.phase = obs.phase;
  state.legalActions = Array.isArray(obs.legalActions) ? obs.legalActions : [];
  applyPublic(state, obs.publicState);
  applyEffects(state, obs.effects);
  if ("steps" in obs) state.steps = obs.steps;
  if ("empty" in obs) state.empty = obs.empty;
  if ("preset" in obs) state.preset = obs.preset;
  if ("won" in obs) state.won = obs.won === true;
}

export function ourApplySeq(seen, playerId, mark) {
  let seq = 0;
  for (const item of seen) {
    if (
      item._seq > mark &&
      item.type === "move_applied" &&
      item.payload &&
      item.payload.by &&
      item.payload.by.playerId === playerId
    ) {
      seq = item._seq;
    }
  }
  return seq;
}

export function disconnectExtra(message) {
  if (!/websocket closed/i.test(message)) return { ok: false, error: message };
  return { ok: false, error: "websocket closed", recoverable: true, hint: RECONNECT_HINT };
}

export function opponentMove(seen, playerId) {
  let found = null;
  for (const msg of seen) {
    if (msg.type !== "move_applied" || !msg.payload) continue;
    const by = msg.payload.by && msg.payload.by.playerId;
    if (typeof by === "string" && by !== playerId) found = msg.payload.action ?? null;
  }
  return found;
}

export function canConfigure(you, phase) {
  if (!you || typeof you !== "object") return false;
  if (phase && phase !== "lobby") return false;
  // canConfig is the server bit (playerId === hostId). role "host" is the same
  // fact after a seat claim, but a payload that says canConfig false must not
  // be overridden by role. Missing canConfig keeps the older role fallback.
  if (you.canConfig === false) return false;
  if (you.canConfig === true) return true;
  return you.role === "host";
}

export function configBlockedReason(you, phase) {
  if (phase && phase !== "lobby") return "config locked; room is not a lobby";
  return "not the config host; ignoring --config";
}

export function youFromSeat(prev, payload) {
  const fromServer = payload.you && typeof payload.you === "object" ? { ...payload.you } : null;
  if (fromServer) {
    if (typeof fromServer.canConfig !== "boolean" && typeof payload.canConfig === "boolean") {
      fromServer.canConfig = payload.canConfig;
    }
    if (fromServer.seat == null && payload.seat != null) fromServer.seat = payload.seat;
    if (fromServer.role == null && payload.role != null) fromServer.role = payload.role;
    return fromServer;
  }
  if (!prev || typeof prev !== "object") return prev;
  const next = { ...prev, seat: payload.seat ?? prev.seat, color: payload.seat ?? prev.color };
  if (payload.role != null) next.role = payload.role;
  if (typeof payload.canConfig === "boolean") next.canConfig = payload.canConfig;
  return next;
}

export function isSpectator(state) {
  return !state.you || state.you.seat === "spectator" || state.you.seat == null;
}

export function stateFromJoined(args, joined) {
  const state = blankState(args);
  const payload = joined.payload || {};
  state.roomCode = payload.roomCode || args.code;
  state.you = payload.you || null;
  state.phase = payload.phase || null;
  state.reclaimed = payload.reclaimed === true;
  state.reusedRoom =
    payload.reusedRoom === true || (args.command === "create_room" && state.you && state.you.canConfig === false);
  if (state.roomCode) {
    state.playUrl = humanPlayUrl(httpOriginFrom(args), args.game, state.roomCode);
  }
  return state;
}


export function snapshot(args, state, ok, extra = {}) {
  const you = state.you && typeof state.you === "object" ? state.you : null;
  const body = {
    ok: extra.error ? false : ok,
    event: extra.event || state.lastEvent,
    you: you ? { ...you } : you,
    turn: state.turn,
    legalActions: state.legalActions.map((action) => (action && typeof action === "object" ? { ...action } : action)),
    phase: state.phase,
    roomCode: state.roomCode,
    canConfig: you?.canConfig === true,
    lastOpponentMove: state.lastOpponentMove,
    result: state.result,
  };
  if (state.listenBase) {
    body.port = state.listenPort;
    body.base = state.listenBase;
  }
  if (extra.error || (!body.ok && state.errorText)) body.error = extra.error || state.errorText;
  if (state.recoverable) body.recoverable = true;
  if (state.hint) body.hint = state.hint;
  body.board = state.board ?? null;
  body.effects = Array.isArray(state.effects) ? state.effects : [];
  body.game = args.game || state.game || null;
  if (state.steps != null) body.steps = state.steps;
  if (state.empty != null) body.empty = state.empty;
  if (state.preset != null) body.preset = state.preset;
  if (state.won != null) body.won = state.won === true;
  return body;
}

export function yourTurnReady(state) {
  return state.lastEvent === "your_turn" && !state.awaitingAck && !state.result && state.legalActions.length > 0;
}

export function waitMatches(state, target) {
  if (state.fatal || state.lastEvent === "game_over" || state.lastEvent === "room_closed" || state.result) return true;
  if (target === "game_over") return false;
  if (target === "your_turn") return yourTurnReady(state);
  return state.lastEvent === target && !state.awaitingAck;
}

export function actionMatches(action, move) {
  if (!action || typeof action !== "object") return false;
  if (Number.isInteger(move.index) && action.index === move.index) return true;
  if (Number.isInteger(move.row) && Number.isInteger(move.col) && action.row === move.row && action.col === move.col) {
    return true;
  }
  return false;
}

export function moveInLegal(state, move) {
  if (!state.legalActions.length) return false;
  return state.legalActions.some((action) => actionMatches(action, move));
}

export function moveRejectReason(state, move) {
  if (state.result || state.lastEvent === "game_over") return "game is over";
  if (state.awaitingAck) return "not your turn";
  if (!moveInLegal(state, move)) return "move is not in legalActions";
  return "";
}

export function parseJsonObject(text, label) {
  if (!text || !String(text).trim()) throw new CliError(`${label} must be a JSON object`);
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new CliError(`${label} must be a JSON object`);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new CliError(`${label} must be a JSON object`);
  }
  return value;
}

export function parseMoveBody(text) {
  const value = parseJsonObject(text, "move");
  const move = {};
  if (Number.isInteger(value.index) && value.index >= 0) move.index = value.index;
  if (Number.isInteger(value.row) && value.row >= 0) move.row = value.row;
  if (Number.isInteger(value.col) && value.col >= 0) move.col = value.col;
  if (move.index == null && (move.row == null || move.col == null)) {
    throw new CliError("move requires row and col, or index");
  }
  return move;
}

export function parseSeatBody(text) {
  const value = parseJsonObject(text, "seat");
  const seat = typeof value.seat === "string" ? value.seat.trim().toLowerCase() : "";
  if (!validSeat(seat)) throw new CliError("seat must be red, blue, or player");
  return seat;
}

export function parseTimeoutQuery(raw) {
  if (raw == null || raw === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new CliError("timeout must be a non-negative number of seconds");
  return Math.min(value, 86400);
}
