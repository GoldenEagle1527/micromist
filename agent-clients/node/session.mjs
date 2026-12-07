import { CliError } from "./errors.mjs";
import { prepareRoom } from "./cli.mjs";
import { INTERRUPT, connect, delay, retriable } from "./socket.mjs";
import {
  applyEffects,
  applyObservation,
  applyPublic,
  boardSizeOf,
  canConfigure,
  configBlockedReason,
  disconnectExtra,
  effectsFromFrames,
  isSpectator,
  moveRejectReason,
  opponentMove,
  ourApplySeq,
  snapshot,
  stateFromJoined,
  youFromSeat,
} from "./protocol.mjs";
import { emit, notifyWaiters, requestExit, runtime } from "./runtime.mjs";

export async function connectAndJoin(args) {
  const timeoutMs = args.budgetMs > 0 ? args.budgetMs : 20000;
  let lastErr = null;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    let sock = null;
    try {
      sock = await connect(args.url, timeoutMs);
      sock.send("join", {
        playerId: args.playerId,
        name: args.name,
        kind: "agent",
        game: args.game,
      });
      const joined = await sock.waitFor(
        (msg) => msg.type === "joined" || msg.type === "error",
        timeoutMs,
      );
      if (joined.type === "error") {
        const message = String((joined.payload && joined.payload.message) || "join failed");
        throw new CliError(message);
      }
      await sock.idle();
      sock.startKeepalive();
      return { sock, joined };
    } catch (err) {
      lastErr = err;
      if (sock) sock.close();
      if (attempt === 4 || err instanceof CliError || !retriable(err)) break;
      console.error(`join attempt ${attempt} failed: ${err.message}; retrying`);
      await delay(250 * attempt);
    }
  }
  throw lastErr instanceof Error ? lastErr : new CliError("join failed");
}

export async function maybeConfig(sock, joined, config) {
  if (!config) return;
  const you = joined.payload && joined.payload.you;
  const phase = joined.payload && joined.payload.phase;
  if (!canConfigure(you, phase)) {
    throw new CliError(configBlockedReason(you, phase));
  }
  sock.buf = sock.buf.filter((msg) => msg.type !== "room");
  sock.send("set_config", config);
  const msg = await sock.waitFor((item) => item.type === "room" || item.type === "error", 15000);
  if (msg.type === "error") {
    const message = String((msg.payload && msg.payload.message) || "set_config failed");
    throw new CliError(message);
  }
}

export async function maybeClaim(sock, args, state) {
  if (!args.seat) return;
  const timeoutMs = args.budgetMs > 0 ? args.budgetMs : 15000;
  sock.send("claim_seat", { seat: args.seat });
  const msg = await sock.waitFor(
    (item) => item.type === "seated" || item.type === "error",
    timeoutMs,
  );
  if (msg.type === "error") {
    const message = String((msg.payload && msg.payload.message) || "claim_seat failed");
    throw new CliError(message);
  }
  const payload = msg.payload || {};
  state.you = youFromSeat(state.you, payload);
  emit(args, state, "seated", { ok: true });
}

export async function fillResult(sock, state, moveMsg) {
  let over = null;
  const index = sock.buf.findIndex((msg) => msg.type === "game_over");
  if (index >= 0) over = sock.buf.splice(index, 1)[0];
  else {
    const deadline = Date.now() + 800;
    while (Date.now() < deadline) {
      try {
        const next = await sock.waitFor((msg) => msg.type === "game_over", Math.max(1, deadline - Date.now()));
        if (next === INTERRUPT) continue;
        over = next;
        break;
      } catch {
        over = null;
        break;
      }
    }
  }
  const payload = (over && over.payload) || {};
  const fromMove = (moveMsg && moveMsg.payload) || {};
  const full = fromMove.publicState && fromMove.publicState.fullState;
  state.result = {
    winner: payload.winner ?? (full && full.winner) ?? null,
    winnerColor: payload.winnerColor ?? null,
    winReason: payload.winReason ?? (full && full.winReason) ?? null,
  };
  state.legalActions = [];
}

export function settlePending(box, result) {
  if (!box || box.settled) return;
  box.settled = true;
  box.resolve(result);
}

export function failPending(session, status, body, exitCode) {
  const result = { status, body, exitCode };
  settlePending(session.pendingMove, result);
  settlePending(session.pendingSeat, result);
  settlePending(session.pendingConfig, result);
  session.pendingMove = null;
  session.pendingSeat = null;
  session.pendingConfig = null;
  while (session.commands.length) {
    settlePending(session.commands.shift(), result);
  }
}

export function createSession(sock, args, state) {
  return {
    sock,
    args,
    state,
    commands: [],
    pendingMove: null,
    pendingSeat: null,
    pendingConfig: null,
    pumpWaiting: false,
    pumpStarted: false,
    stopped: false,
  };
}

export function enqueue(session, type, payload) {
  return new Promise((resolve, reject) => {
    session.commands.push({ type, payload, resolve, reject, settled: false });
    if (session.pumpWaiting) session.sock.interrupt();
  });
}

export function busy(session) {
  return session.pendingMove || session.pendingSeat || session.pendingConfig;
}

export function beginMove(session, move) {
  const reason = moveRejectReason(session.state, move);
  if (reason) {
    return { immediate: { status: 400, body: snapshot(session.args, session.state, false, { error: reason }) } };
  }
  const mark = session.sock.highWater();
  session.state.awaitingAck = true;
  session.state.moveMark = mark;
  session.sock.send("move", move);
  return { pending: "move", mark };
}

export function beginAction(session, type, payload) {
  const mark = session.sock.highWater();
  session.sock.send(type, payload || {});
  return { pending: "move", mark };
}

export function beginSeat(session, seat) {
  const mark = session.sock.highWater();
  session.sock.send("claim_seat", { seat });
  return { pending: "seat", mark };
}

export function beginConfig(session, config) {
  const you = session.state.you;
  const phase = session.state.phase;
  if (!canConfigure(you, phase)) {
    const message = configBlockedReason(you, phase);
    emit(session.args, session.state, "error", { ok: false, error: message });
    return {
      immediate: {
        status: 409,
        body: snapshot(session.args, session.state, false, { error: message }),
        exitCode: 1,
      },
    };
  }
  const mark = session.sock.highWater();
  session.sock.buf = session.sock.buf.filter((msg) => msg.type !== "room" || msg._seq > mark);
  session.sock.send("set_config", config);
  return { pending: "config", mark };
}

export function startCommand(session, box) {
  try {
    let started;
    if (box.type === "move") started = beginMove(session, box.payload);
    else if (box.type === "seat") started = beginSeat(session, box.payload);
    else if (box.type === "config") started = beginConfig(session, box.payload);
    else if (box.type === "surrender") started = beginAction(session, "surrender", {});
    else if (box.type === "rematch") started = beginAction(session, "rematch", {});
    else {
      settlePending(box, { status: 500, body: snapshot(session.args, session.state, false, { error: "unknown command" }) });
      return;
    }
    if (started.immediate) {
      settlePending(box, started.immediate);
      if (started.immediate.exitCode != null) requestExit(started.immediate.exitCode);
      return;
    }
    const pending = { ...box, mark: started.mark };
    if (started.pending === "move") session.pendingMove = pending;
    else if (started.pending === "seat") session.pendingSeat = pending;
    else session.pendingConfig = pending;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    settlePending(box, { status: 400, body: snapshot(session.args, session.state, false, { error: message }) });
  }
}

export async function finishGame(session, msg) {
  const payload = msg.payload || {};
  session.state.result = {
    winner: payload.winner ?? null,
    winnerColor: payload.winnerColor ?? null,
    winReason: payload.winReason ?? null,
  };
  session.state.legalActions = [];
  session.state.awaitingAck = false;
  session.state.lastOpponentMove = opponentMove(session.sock.seen, session.args.playerId) ?? session.state.lastOpponentMove;
  emit(session.args, session.state, "game_over", { ok: true });
  const body = snapshot(session.args, session.state, true);
  if (session.pendingMove && msg._seq > session.pendingMove.mark) {
    const box = session.pendingMove;
    session.pendingMove = null;
    settlePending(box, { status: 200, body, exitCode: 0 });
  }
  requestExit(0);
}

export async function applyMessage(session, msg) {
  const { args, state, sock } = session;
  const type = msg.type;
  const payload = msg.payload || {};
  if (type === "state") {
    if (Array.isArray(payload.animationFrames)) {
      state.effects = effectsFromFrames(payload.animationFrames, boardSizeOf(state, payload));
    }
    return;
  }
  if (type === "room") {
    if (typeof payload.phase === "string") state.phase = payload.phase;
    if (session.pendingConfig && msg._seq > session.pendingConfig.mark) {
      const box = session.pendingConfig;
      session.pendingConfig = null;
      settlePending(box, { status: 200, body: snapshot(args, state, true) });
    }
    return;
  }
  if (type === "seated") {
    state.you = youFromSeat(state.you, payload);
    emit(args, state, "seated", { ok: true });
    if (session.pendingSeat && msg._seq > session.pendingSeat.mark) {
      const box = session.pendingSeat;
      session.pendingSeat = null;
      settlePending(box, { status: 200, body: snapshot(args, state, true) });
    }
    return;
  }
  if (type === "error") {
    const message = String(payload.message || "error");
    if (session.pendingConfig && msg._seq > session.pendingConfig.mark) {
      emit(args, state, "error", { ok: false, error: message });
      const box = session.pendingConfig;
      session.pendingConfig = null;
      settlePending(box, {
        status: 409,
        body: snapshot(args, state, false, { error: message }),
        exitCode: 1,
      });
      requestExit(1);
      return;
    }
    if (session.pendingSeat && msg._seq > session.pendingSeat.mark) {
      emit(args, state, "error", { ok: false, error: message });
      const box = session.pendingSeat;
      session.pendingSeat = null;
      settlePending(box, { status: 409, body: snapshot(args, state, false, { error: message }) });
      return;
    }
    if (session.pendingMove && msg._seq > session.pendingMove.mark) {
      state.awaitingAck = false;
      emit(args, state, "error", { ok: false, error: message });
      const box = session.pendingMove;
      session.pendingMove = null;
      settlePending(box, { status: 400, body: snapshot(args, state, false, { error: message }) });
      return;
    }
    emit(args, state, "error", { ok: false, error: message });
    return;
  }
  if (type === "move_applied") {
    const by = payload.by && payload.by.playerId;
    const ours = typeof by === "string" && by === args.playerId;
    if (typeof by === "string" && by !== args.playerId) state.lastOpponentMove = payload.action ?? null;
    applyPublic(state, payload.publicState);
    applyEffects(state, payload.effects);
    if (payload.gameOver === true) {
      await fillResult(sock, state, msg);
      state.awaitingAck = false;
      state.lastOpponentMove = opponentMove(sock.seen, args.playerId) ?? state.lastOpponentMove;
      emit(args, state, "game_over", { ok: true });
      const body = snapshot(args, state, true);
      if (session.pendingMove) {
        const box = session.pendingMove;
        session.pendingMove = null;
        settlePending(box, { status: 200, body, exitCode: 0 });
      }
      requestExit(0);
      return;
    }
    if (ours && session.pendingMove && msg._seq > session.pendingMove.mark) {
      state.awaitingAck = false;
      state.legalActions = [];
      state.lastEvent = "move_applied";
      state.errorText = null;
      const box = session.pendingMove;
      session.pendingMove = null;
      settlePending(box, { status: 200, body: snapshot(args, state, true) });
      notifyWaiters();
      return;
    }
    if (isSpectator(state)) {
      state.lastOpponentMove = payload.action ?? state.lastOpponentMove;
      emit(args, state, "watch", { ok: true });
      return;
    }
    if (typeof by === "string" && by !== args.playerId) emit(args, state, "opponent", { ok: true });
    return;
  }
  if (type === "your_turn") {
    if (state.awaitingAck) {
      const applied = ourApplySeq(sock.seen, args.playerId, state.moveMark);
      if (!(applied > 0 && msg._seq > applied)) return;
    }
    state.awaitingAck = false;
    applyObservation(state, payload.observation);
    applyPublic(state, payload.publicState);
    if (Array.isArray(payload.legalActions)) state.legalActions = payload.legalActions;
    state.lastOpponentMove = opponentMove(sock.seen, args.playerId) ?? state.lastOpponentMove;
    emit(args, state, "your_turn", { ok: true });
    return;
  }
  if (type === "game_over") {
    await finishGame(session, msg);
    return;
  }
  if (type === "room_closed") {
    emit(args, state, "room_closed", { ok: false, error: "Room closed" });
    const body = snapshot(args, state, false, { error: "Room closed" });
    failPending(session, 409, body, 1);
    requestExit(1);
    return;
  }
  if (type === "observation") {
    applyObservation(state, payload.observation || payload);
  }
}

export function onPumpFailure(session, err) {
  if (runtime.quitting || runtime.exitTimer) return;
  const message = err instanceof Error ? err.message : String(err);
  const event = /timeout/i.test(message) && !/websocket closed/i.test(message) ? "timeout" : "error";
  const extra = /websocket closed/i.test(message) ? disconnectExtra(message) : { ok: false, error: message };
  session.state.fatal = true;
  emit(session.args, session.state, event, extra);
  const body = snapshot(session.args, session.state, false, { error: extra.error || message });
  failPending(session, 500, body, 1);
  requestExit(1);
}

export async function pump(session) {
  while (!session.stopped && !runtime.quitting) {
    if (session.commands.length && !busy(session)) {
      session.sock._interrupted = false;
      startCommand(session, session.commands.shift());
      continue;
    }
    let msg;
    session.pumpWaiting = true;
    try {
      msg = await session.sock.waitFor(() => true, session.args.budgetMs);
    } catch (err) {
      session.pumpWaiting = false;
      onPumpFailure(session, err);
      return;
    }
    session.pumpWaiting = false;
    if (msg === INTERRUPT) continue;
    try {
      await applyMessage(session, msg);
    } catch (err) {
      onPumpFailure(session, err);
      return;
    }
  }
}

export async function originFetch(args, pathname, accept) {
  const origin = httpOriginFrom(args);
  const res = await fetch(`${origin}${pathname}`, { headers: { accept: accept || "application/json, text/markdown, */*" } });
  const text = await res.text();
  return { status: res.status, contentType: res.headers.get("content-type") || "text/plain; charset=utf-8", text };
}

export function sendRaw(res, status, contentType, text) {
  res.writeHead(status, {
    "content-type": contentType,
    "content-length": Buffer.byteLength(text),
    "cache-control": "no-store",
  });
  res.end(text);
}

export async function attachRoom(session) {
  if (session.sock) throw new CliError("a room session is already open; POST /shutdown first");
  prepareRoom(session.args);
  const connected = await connectAndJoin(session.args);
  runtime.activeSock = connected.sock;
  session.sock = connected.sock;
  Object.assign(session.state, stateFromJoined(session.args, connected.joined));
  emit(session.args, session.state, "joined", { ok: true });
  await maybeConfig(session.sock, connected.joined, session.args.config);
  await maybeClaim(session.sock, session.args, session.state);
  await session.sock.idle();
  if (isSpectator(session.state)) emit(session.args, session.state, "spectator", { ok: true });
  if (!session.pumpStarted) {
    session.pumpStarted = true;
    pump(session).catch((err) => onPumpFailure(session, err));
  }
}
