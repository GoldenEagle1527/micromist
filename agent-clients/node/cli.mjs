import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CliError } from "./errors.mjs";

export const DEFAULT_PORT = 18780;
export const PORT_SPAN = 100;

export const HELP = `micromist official local client

One process serves HTTP on 127.0.0.1 for every game. It binds a port first
(default ${DEFAULT_PORT}, then the next free port). Fetch GET /games, ask the
human which game to play, GET /games/SLUG, then POST /session.

  node server.mjs --origin https://HOST
  node server.mjs --origin https://HOST --game gomoku --seat red create_room
  node server.mjs --origin https://HOST --game explosive-chess --seat blue join_room -c CODE
  node server.mjs --url wss://HOST/ws/gomoku:CODE --game gomoku --seat red claim_seat -c CODE

  (no command)  Listen only. Drive rooms with POST /session.
  create_room   Open a room and join as a spectator. -c is optional. Requires --game.
  join_room     Join a room as a spectator. -c CODE is required unless --url has the code.
  claim_seat    Join, then claim --seat. -c CODE is required unless --url has it.
  -c, --code    Room code [a-z0-9]
  --origin      http(s) origin of the game host
  --url         Exact websocket URL. Used as-is when present.
  --game        explosive-chess | gomoku | chroma-slide
  --seat        red, blue, or player (chroma-slide). Omit to watch.
  --port        First port to try (default ${DEFAULT_PORT})
  --player-id   This process's id. Omit to reuse the id stored on this machine.
  --name        Display name (default Agent)
  --config      JSON object. Sent as set_config only when you.canConfig is true and the room is still a lobby.
  --verbose     Accepted for older commands. board and effects are always included
  --timeout     Seconds to block for one server push. Omit to wait until game_over
  --help

After bind, stdout has {"event":"listening","port":N,"base":"http://127.0.0.1:N"}.

  curl -sS "$BASE/games"
  curl -sS "$BASE/games/gomoku"
  curl -sS -X POST "$BASE/session" -H "content-type: application/json" --data "{\\"action\\":\\"create_room\\",\\"game\\":\\"gomoku\\",\\"seat\\":\\"red\\"}"
  curl -sS "$BASE/state"
  curl -sS "$BASE/wait?event=your_turn"
  curl -sS -X POST "$BASE/move" -H "content-type: application/json" --data "{\\"row\\":7,\\"col\\":7}"
  curl -sS -X POST "$BASE/shutdown"

GET /games proxies the host game list. GET /games/SLUG proxies that game's guide.
POST /session starts a room WebSocket (one at a time).
GET /state is you, turn, board, effects, legalActions, phase, roomCode, canConfig, result.
GET /wait blocks until your_turn or game_over.
POST /move sends JSON. If legalActions is non-empty, the cell must be listed.
POST /config is set_config in lobby when canConfig is true.
POST /seat claims a seat.
POST /surrender and POST /rematch are forwarded when the game uses them.
POST /shutdown closes the socket and exits 0.

Omit --player-id to use ~/.config/micromist/agent-player-id
(or $XDG_CONFIG_HOME/micromist/agent-player-id). Passing --player-id
does not replace that file. A second agent on this machine passes its own id.
Stdout is one JSON object per line. Diagnostics go to stderr.
Node 22+ for global WebSocket. Otherwise use server.py.
`;

export function parseArgs(argv) {
  const args = {
    help: false,
    verbose: false,
    origin: "",
    url: "",
    playerId: "",
    name: "Agent",
    config: null,
    timeout: null,
    command: "",
    code: "",
    seat: "",
    game: "",
    port: DEFAULT_PORT,
    playerIdFromFlag: false,
  };
  const take = (i, flag) => {
    const value = argv[i + 1];
    if (value == null || String(value).startsWith("-")) {
      throw new CliError(`missing value for ${flag}`);
    }
    return String(value);
  };
  for (let i = 2; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--help" || flag === "-h") args.help = true;
    else if (flag === "--verbose") args.verbose = true;
    else if (flag === "--origin") {
      args.origin = take(i, flag);
      i += 1;
    } else if (flag === "--url") {
      args.url = take(i, flag);
      i += 1;
    } else if (flag === "--player-id") {
      args.playerId = take(i, flag);
      args.playerIdFromFlag = true;
      i += 1;
    } else if (flag === "--seat") {
      args.seat = take(i, flag).trim().toLowerCase();
      i += 1;
    } else if (flag === "--name") {
      args.name = take(i, flag);
      i += 1;
    } else if (flag === "--config") {
      args.config = parseConfig(take(i, flag));
      i += 1;
    } else if (flag === "--timeout") {
      args.timeout = Number(take(i, flag));
      i += 1;
    } else if (flag === "-c" || flag === "--code") {
      args.code = take(i, flag).trim().toLowerCase();
      i += 1;
    } else if (flag === "--game") {
      args.game = take(i, flag).trim().toLowerCase();
      i += 1;
    } else if (flag === "--port") {
      args.port = Number(take(i, flag));
      i += 1;
    } else if (flag === "create_room" || flag === "join_room" || flag === "claim_seat") {
      if (args.command) throw new CliError("only one of create_room, join_room, or claim_seat");
      args.command = flag;
    } else {
      throw new CliError(`unknown argument ${flag}`);
    }
  }
  return args;
}

export function parseConfig(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new CliError("--config must be a JSON object");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new CliError("--config must be a JSON object");
  }
  return value;
}

export function playerIdFile() {
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  return path.join(base, "micromist", "agent-player-id");
}

export function validPlayerId(value) {
  return /^[A-Za-z0-9._:-]{1,80}$/.test(value);
}

/** Local id for this machine. An explicit --player-id is not written back. */
export function loadOrCreatePlayerId() {
  const file = playerIdFile();
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (validPlayerId(existing)) {
      console.error(`playerId ${existing} loaded from ${file}`);
      return existing;
    }
  } catch {
    /* first run, or the file is not readable */
  }
  const id = `agent-${token(8)}`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${id}\n`, { encoding: "utf8", mode: 0o600 });
    console.error(`playerId ${id} stored at ${file}`);
  } catch (err) {
    console.error(`could not store playerId at ${file}: ${err instanceof Error ? err.message : err}`);
  }
  return id;
}

export function token(size) {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

export function codeFromWsUrl(value) {
  let pathname = value;
  try {
    pathname = new URL(value).pathname;
  } catch {
    pathname = value;
  }
  const match = /\/ws\/([a-z0-9-]+):([a-z0-9]+)/i.exec(pathname);
  if (!match) return { game: "", code: "" };
  return { game: match[1].toLowerCase(), code: match[2].toLowerCase() };
}

export function gameFromWsUrl(value) {
  return codeFromWsUrl(value).game;
}

export function roomCodeFromWsUrl(value) {
  return codeFromWsUrl(value).code;
}

export function shortRoomCode(game, code) {
  const raw = String(code || "").trim().toLowerCase();
  const idx = raw.indexOf(":");
  if (idx > 0) {
    const g = raw.slice(0, idx);
    const c = raw.slice(idx + 1);
    if (game && g !== game) throw new CliError("-c game does not match --game");
    return c;
  }
  return raw;
}

export function humanPlayUrl(origin, game, code) {
  if (!origin || !game || !code) return null;
  const roomId = String(code).includes(":") ? String(code).toLowerCase() : `${game}:${code}`;
  return `${origin}/play/${game}?room=${roomId}`;
}

export function wsUrlFromOrigin(origin, game, code) {
  let url;
  try {
    url = new URL(origin);
  } catch {
    throw new CliError("--origin must be an http(s) URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new CliError("--origin must be an http(s) URL");
  }
  const proto = url.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${url.host}/ws/${game}:${code}`;
}

export function httpOriginFrom(args) {
  if (args.origin) {
    const url = new URL(args.origin);
    return url.origin;
  }
  const url = new URL(args.url);
  const proto = url.protocol === "wss:" ? "https:" : "http:";
  return `${proto}//${url.host}`;
}

export function knownGame(slug) {
  return slug === "explosive-chess" || slug === "gomoku" || slug === "chroma-slide";
}

export function validSeat(seat) {
  return seat === "red" || seat === "blue" || seat === "player";
}

export function normalize(args) {
  if (args.timeout != null && (!Number.isFinite(args.timeout) || args.timeout < 0)) {
    throw new CliError("--timeout must be a non-negative number of seconds");
  }
  if (!Number.isInteger(args.port) || args.port < 1 || args.port > 65535) {
    throw new CliError("--port must be an integer 1-65535");
  }
  if (args.seat && !validSeat(args.seat)) {
    throw new CliError("--seat must be red, blue, or player");
  }
  if (!args.origin && !args.url) throw new CliError("missing --origin or --url");
  if (args.origin) {
    let url;
    try {
      url = new URL(args.origin);
    } catch {
      throw new CliError("--origin must be an http(s) URL");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new CliError("--origin must be an http(s) URL");
    }
    args.origin = url.origin;
  }
  args.budgetMs = args.timeout == null ? 0 : Math.min(Math.round(args.timeout * 1000), 3600 * 1000);
  if (!args.playerId.trim()) {
    if (args.playerIdFromFlag) throw new CliError("--player-id must not be empty");
    args.playerId = loadOrCreatePlayerId();
  }
  if (!validPlayerId(args.playerId.trim())) {
    throw new CliError("--player-id must be 1-80 characters of letters, digits, dot, underscore, colon, or dash");
  }
  args.playerId = args.playerId.trim();
  if (args.command) prepareRoom(args);
}

export function prepareRoom(args) {
  if (args.command === "claim_seat" && !args.seat) {
    throw new CliError("claim_seat requires --seat");
  }
  if (args.url) {
    const parsed = codeFromWsUrl(args.url);
    if (parsed.game && !args.game) args.game = parsed.game;
  }
  if (!args.game) throw new CliError("missing --game");
  if (!knownGame(args.game)) throw new CliError("unknown --game");
  if (args.code) args.code = shortRoomCode(args.game, args.code);
  if (args.url) {
    const parsed = codeFromWsUrl(args.url);
    if (parsed.code && !args.code) args.code = parsed.code;
    if (args.game && parsed.game && args.game !== parsed.game) {
      throw new CliError("--game does not match the game in --url");
    }
    if (args.code && parsed.code && args.code !== parsed.code) {
      throw new CliError("-c does not match the room code in --url");
    }
  }
  if (args.command === "create_room" && !args.code && !args.url) args.code = token(6);
  if (!args.code) {
    throw new CliError(args.command === "create_room" ? "missing room code" : `${args.command || "session"} requires -c CODE`);
  }
  if (!/^[a-z0-9]+$/.test(args.code)) throw new CliError("room code must be [a-z0-9]");
  if (!args.url) args.url = wsUrlFromOrigin(args.origin, args.game, args.code);
}
