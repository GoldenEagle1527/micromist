/**
 * Official micromist local client for every game.
 *
 * Listens on 127.0.0.1 first (default port 18780, then the next free port).
 * Fetch GET /games, then POST /session to create or join a room.
 *
 *   node server.mjs --origin https://HOST
 *   node server.mjs --origin https://HOST --game gomoku --seat red create_room
 *
 * Node 22+ (global WebSocket). On older Node, use server.py.
 * Stdout is one JSON object per line. After bind:
 * {"event":"listening","port":N,"base":"http://127.0.0.1:N"}.
 * Diagnostics go to stderr.
 */
import { HELP, normalize, parseArgs } from "./cli.mjs";
import { listenAndServe } from "./http.mjs";
import { blankState, disconnectExtra } from "./protocol.mjs";
import { emit, fail, shutdown } from "./runtime.mjs";
import { attachRoom, createSession } from "./session.mjs";

export async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    process.stdout.write(HELP);
    process.exit(0);
  }
  normalize(args);
  const state = blankState(args);
  const session = createSession(null, args, state);
  try {
    await listenAndServe(session, !args.command);
    if (args.command) {
      await attachRoom(session);
      emit(args, session.state, "listening", {
        ok: true,
        port: session.state.listenPort,
        base: session.state.listenBase,
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const event = /timeout/i.test(message) && !/websocket closed/i.test(message) ? "timeout" : "error";
    const extra = /websocket closed/i.test(message) ? disconnectExtra(message) : { ok: false, error: message };
    emit(args, session.state, event, extra);
    shutdown(1);
  }
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  fail(message);
});
