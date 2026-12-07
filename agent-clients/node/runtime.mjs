export const runtime = {
  quitting: false,
  exitTimer: null,
  httpServer: null,
  activeSock: null,
  httpWaiters: [],
};

export function writeLine(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

export function notifyWaiters() {
  for (const waiter of [...runtime.httpWaiters]) waiter.check();
}

export function emit(args, state, event, extra = {}) {
  if (event !== "listening") {
    state.lastEvent = event;
    state.errorText = extra.error || null;
    state.recoverable = extra.recoverable === true;
    state.hint = extra.hint || null;
  }
  const line = {
    event,
    ok: extra.ok !== false,
    you: state.you,
    lastOpponentMove: state.lastOpponentMove,
    legalActions: state.legalActions,
    turn: state.turn,
    roomCode: state.roomCode,
  };
  if (event === "joined") {
    line.playerId = args.playerId;
    line.reclaimed = state.reclaimed;
    line.reusedRoom = state.reusedRoom === true;
    line.canConfig = state.you?.canConfig === true;
    line.playUrl = state.playUrl;
    line.phase = state.phase;
  }
  if (event === "seated") line.canConfig = state.you?.canConfig === true;
  if (event === "game_over") line.result = state.result;
  if (event === "listening") {
    line.port = extra.port;
    line.base = extra.base;
  }
  if (extra.error) line.error = extra.error;
  if (extra.recoverable === true) line.recoverable = true;
  if (extra.hint) line.hint = extra.hint;
  line.board = state.board ?? null;
  line.effects = Array.isArray(state.effects) ? state.effects : [];
  writeLine(line);
  notifyWaiters();
}

export function shutdown(code) {
  if (runtime.quitting) return;
  runtime.quitting = true;
  if (runtime.exitTimer) clearTimeout(runtime.exitTimer);
  if (runtime.activeSock) runtime.activeSock.close();
  const finish = () => {
    process.stdout.write("", () => process.exit(code));
  };
  if (runtime.httpServer) {
    runtime.httpServer.close(finish);
    setTimeout(finish, 200).unref?.();
    return;
  }
  finish();
}

export function requestExit(code) {
  if (runtime.exitTimer || runtime.quitting) return;
  runtime.exitTimer = setTimeout(() => shutdown(code), 50);
}

export function fail(message) {
  writeLine({
    event: /timeout/i.test(message) ? "timeout" : "error",
    ok: false,
    error: message,
    you: null,
    lastOpponentMove: null,
    legalActions: [],
    turn: null,
    roomCode: null,
  });
  process.stdout.write("", () => process.exit(1));
}
