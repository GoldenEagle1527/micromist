/**
 * Characterization tests for the official agent client modules.
 * Run: npm run test:agent-client
 */
import { createChecker } from "./lib/checks";
import { CliError } from "../agent-clients/node/errors.mjs";
import { normalize, parseArgs, shortRoomCode, validSeat } from "../agent-clients/node/cli.mjs";
import {
  actionMatches,
  applyObservation,
  applyPublic,
  blankState,
  canConfigure,
  configBlockedReason,
  coordFromIndex,
  disconnectExtra,
  effectsFromFrames,
  isSpectator,
  moveRejectReason,
  opponentMove,
  snapshot,
  waitMatches,
  youFromSeat,
} from "../agent-clients/node/protocol.mjs";
import { beginMove, busy, createSession, enqueue } from "../agent-clients/node/session.mjs";

const c = createChecker();

c.section("cli");
{
  const help = parseArgs(["node", "server.mjs", "--help"]);
  c.check(help.help === true, "--help");
  try {
    parseArgs(["node", "server.mjs", "--origin"]);
    c.check(false, "missing --origin value");
  } catch (err) {
    c.check(err instanceof CliError && /missing value/.test(err.message), "missing --origin value");
  }
  const args = parseArgs([
    "node",
    "server.mjs",
    "--origin",
    "https://play.example",
    "--game",
    "gomoku",
    "--seat",
    "red",
    "create_room",
    "-c",
    "abcd12",
    "--player-id",
    "agent-test",
  ]);
  normalize(args);
  c.check(args.origin === "https://play.example" && args.url.includes("/ws/gomoku:abcd12"), "normalize builds ws url");
  c.check(shortRoomCode("gomoku", "gomoku:zz") === "zz", "short room code strips slug");
  c.check(validSeat("player") && !validSeat("black"), "seats are red/blue/player");
}

c.section("protocol");
{
  const args = {
    code: "abcd12",
    game: "explosive-chess",
    origin: "https://play.example",
    url: "wss://play.example/ws/explosive-chess:abcd12",
  };
  const state = blankState(args);
  c.check(state.playUrl === "https://play.example/play/explosive-chess?room=explosive-chess:abcd12", "play url");
  applyPublic(state, { turn: "red", board: [[0]], steps: 3, empty: 4, won: false, config: { preset: "classic" } });
  c.check(state.turn === "red" && state.preset === "classic" && state.steps === 3, "applyPublic copies fields");
  applyObservation(state, {
    you: { seat: "red", canConfig: true },
    phase: "play",
    legalActions: [{ row: 0, col: 1, index: 1 }],
    publicState: { turn: "blue" },
    effects: [{ exploded: { row: 0, col: 0 }, spread: [] }],
  });
  c.check(state.legalActions.length === 1 && state.you?.seat === "red" && state.turn === "blue", "applyObservation");
  c.check(coordFromIndex(7, 3)?.row === 2 && coordFromIndex(7, 3)?.col === 1, "coordFromIndex");
  const effects = effectsFromFrames([{ explodedCell: 0, affectedCells: [1, 99] }], 3);
  c.check(effects.length === 1 && effects[0].spread.length === 1, "effectsFromFrames drops oob cells");
  c.check(actionMatches({ row: 1, col: 2 }, { row: 1, col: 2 }), "actionMatches row/col");
  c.check(actionMatches({ index: 4 }, { index: 4 }) && !actionMatches({ index: 4 }, { index: 5 }), "actionMatches index");
  c.check(canConfigure({ canConfig: true }, "lobby") && !canConfigure({ canConfig: false, role: "host" }, "lobby"), "canConfigure honors false");
  c.check(canConfigure({ role: "host" }, "lobby") && !canConfigure({ canConfig: true }, "play"), "canConfigure role fallback / phase");
  c.check(configBlockedReason({ canConfig: false }, "play").includes("not a lobby"), "config blocked in play");
  c.check(isSpectator({ you: { seat: "spectator" } }) && !isSpectator({ you: { seat: "red" } }), "isSpectator");
  const seated = youFromSeat({ seat: "spectator" }, { you: { seat: "red" }, canConfig: true });
  c.check(seated.seat === "red" && seated.canConfig === true, "youFromSeat copies canConfig");
  const extra = disconnectExtra("websocket closed");
  c.check(extra.recoverable === true && extra.hint != null, "disconnect extra is recoverable");
  state.lastEvent = "your_turn";
  state.awaitingAck = false;
  state.result = null;
  c.check(waitMatches(state, "your_turn") === true, "waitMatches your_turn when legal");
  state.awaitingAck = true;
  c.check(waitMatches(state, "your_turn") === false, "waitMatches waits for ack");
  const over = { ...state, lastEvent: "game_over", result: { winner: "red" }, awaitingAck: false };
  c.check(waitMatches(over, "your_turn") === true, "waitMatches ends on game_over");
  const reject = moveRejectReason({ result: { winner: "red" }, lastEvent: "game_over", awaitingAck: false, legalActions: [] }, { row: 0, col: 0 });
  c.check(reject === "game is over", "moveRejectReason game over");
  const body = snapshot(args, state, true);
  c.check(body.game === "explosive-chess" && Array.isArray(body.effects), "snapshot includes game and effects");
  const found = opponentMove(
    [{ type: "move_applied", payload: { by: { playerId: "them" }, action: { row: 1, col: 1 } } }],
    "us",
  );
  c.check(found?.row === 1, "opponentMove keeps last foreign action");
}

c.section("command queue");
{
  const sock = {
    highWater() {
      return 3;
    },
    send() {},
    buf: [],
  };
  const args = { playerId: "us", game: "gomoku", origin: "https://play.example", code: "aa", url: "wss://x/ws/gomoku:aa" };
  const state = blankState(args);
  state.legalActions = [{ row: 0, col: 0 }];
  state.lastEvent = "your_turn";
  const session = createSession(sock, args, state);
  c.check(!busy(session), "idle session is not busy");
  const blocked = beginMove(session, { row: 9, col: 9 });
  c.check(
    blocked.immediate != null && blocked.immediate.status === 400 && /legalActions/.test(String(blocked.immediate.body.error)),
    "illegal move rejected",
  );
  const started = beginMove(session, { row: 0, col: 0 });
  c.check(started.pending === "move" && state.awaitingAck === true, "beginMove marks ack");
  const queued = enqueue(session, "surrender", {});
  c.check(session.commands.length === 1, "enqueue keeps one command");
  session.commands[0].resolve({ status: 200, body: {} });
  void queued;
}

c.finish();
