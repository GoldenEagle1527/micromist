/**
 * Characterization tests for OnlineRoomClient: URLs, WS send/dispatch, HTTP fallback.
 * Run: npm run test:room-client
 */
import "./lib/node-browser-stubs.ts";
import {
  OnlineRoomClient,
  getOrCreatePlayerId,
  getOrCreatePlayerIdForGame,
  roomHttpUrl,
  roomSocketUrl,
} from "../src/multiplayer/OnlineRoomClient";
import { USER_NAME_KEY } from "../src/lib/user-name";
import { createChecker } from "./lib/checks";

const c = createChecker();

type Listener = (ev?: unknown) => void;

class MockSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: MockSocket[] = [];

  readonly url: string;
  readyState = MockSocket.CONNECTING;
  sent: string[] = [];
  closeCalls: { code?: number; reason?: string }[] = [];
  private listeners = new Map<string, Listener[]>();

  constructor(url: string) {
    this.url = url;
    MockSocket.instances.push(this);
  }

  addEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((row) => row !== fn),
    );
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closeCalls.push({ code, reason });
    this.readyState = MockSocket.CLOSED;
    this.emit("close", { code: code ?? 1000, reason: reason ?? "", wasClean: code === 1000 });
  }

  open(): void {
    this.readyState = MockSocket.OPEN;
    this.emit("open", {});
  }

  message(data: string): void {
    this.emit("message", { data });
  }

  private emit(type: string, ev: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
  }
}

type FetchCall = { url: string; method: string; body: string | null };

const fetchCalls: FetchCall[] = [];
let fetchImpl: (url: string, init?: RequestInit) => { ok: boolean; body: unknown } = () => ({
  ok: true,
  body: { messages: [] },
});

function installGlobals(): void {
  const g = globalThis as typeof globalThis & { WebSocket?: typeof MockSocket };
  g.WebSocket = MockSocket;
  g.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    fetchCalls.push({
      url,
      method: (init?.method ?? "GET").toUpperCase(),
      body: typeof init?.body === "string" ? init.body : null,
    });
    const res = fetchImpl(url, init);
    return {
      ok: res.ok,
      json: async () => res.body,
    } as Response;
  }) as typeof fetch;
}

function reset(): void {
  MockSocket.instances = [];
  fetchCalls.length = 0;
  fetchImpl = () => ({ ok: true, body: { messages: [] } });
  installGlobals();
}

function lastSocket(): MockSocket {
  const ws = MockSocket.instances.at(-1);
  if (!ws) throw new Error("no socket");
  return ws;
}

function tick(ms = 0): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

installGlobals();

c.section("urls and player id");
{
  c.check(
    roomSocketUrl("gomoku:abc123") === "wss://test.local/ws/gomoku%3Aabc123",
    "socket url encodes game:code",
  );
  c.check(
    roomHttpUrl("gomoku:abc123") === "https://test.local/room/gomoku%3Aabc123",
    "http url without player",
  );
  c.check(
    roomHttpUrl("gomoku:abc123", "p1") === "https://test.local/room/gomoku%3Aabc123?playerId=p1",
    "http url with playerId",
  );
  let threw = false;
  try {
    roomSocketUrl("not-a-room");
  } catch {
    threw = true;
  }
  c.check(threw, "socket url rejects a bare code");

  const a = getOrCreatePlayerIdForGame("gomoku");
  const b = getOrCreatePlayerIdForGame("gomoku");
  c.check(a === b && a.length > 0, "player id is stable per game");
  c.check(
    getOrCreatePlayerId("micromist.chroma-slide.playerId") ===
      getOrCreatePlayerIdForGame("chroma-slide"),
    "legacy storage key infers slug",
  );
}

c.section("connect / send / dispatch");
{
  reset();
  const client = new OnlineRoomClient("gomoku");
  const types: string[] = [];
  const payloads: Record<string, unknown>[] = [];
  let opens = 0;
  let closes = 0;
  client.connect("wronggame:abcdef", {
    onOpen: () => {
      opens += 1;
    },
  });
  c.check(MockSocket.instances.length === 0, "wrong game slug does not open a socket");

  client.connect("gomoku:abcdef", {
    onOpen: () => {
      opens += 1;
    },
    onClose: () => {
      closes += 1;
    },
    onWelcome: (p) => {
      types.push("welcome");
      payloads.push(p);
    },
    onRoom: (p) => {
      types.push("room");
      payloads.push(p);
    },
    onError: (p) => {
      types.push("error");
      payloads.push(p);
    },
    onPeerLeft: (p) => {
      types.push("peer_left");
      payloads.push(p);
    },
    onRoomClosed: (p) => {
      types.push("room_closed");
      payloads.push(p);
    },
    onMessage: (type, p) => {
      types.push(type);
      payloads.push(p);
    },
  });
  const ws = lastSocket();
  c.check(ws.url.includes("/ws/gomoku%3Aabcdef"), "connect opens the room socket");
  c.check(client.currentRoomId === "gomoku:abcdef", "currentRoomId is canonical");
  c.check(client.isOpen === false && client.readyState === 0, "connecting is not open");
  c.check(client.send("move", { i: 1 }) === false, "send fails before open");

  ws.open();
  c.check(opens === 1 && client.isOpen && client.readyState === 1, "open fires onOpen");
  c.check(client.send("move", { i: 7 }) === true, "send after open");
  c.check(ws.sent[0] === JSON.stringify({ type: "move", payload: { i: 7 } }), "send is JSON {type,payload}");

  ws.message(JSON.stringify({ type: "welcome", payload: { playerId: "p", seat: "red", role: "host" } }));
  ws.message(JSON.stringify({ type: "room", payload: { players: [], config: {}, phase: "lobby" } }));
  ws.message(JSON.stringify({ type: "error", payload: { message: "no" } }));
  ws.message(JSON.stringify({ type: "peer_left", payload: { playerId: "q" } }));
  ws.message(JSON.stringify({ type: "room_closed", payload: { reason: "gone" } }));
  ws.message(JSON.stringify({ type: "game_start", payload: { turn: 1 } }));
  ws.message("not-json");
  ws.message("ping");
  ws.message("pong");
  c.check(
    types.join(",") === "welcome,room,error,peer_left,room_closed,game_start",
    "dispatch routes known types; ping/pong/junk dropped",
    types.join(","),
  );

  localStorage.setItem(USER_NAME_KEY, "Ada");
  client.join({ playerId: "p1" });
  const joinMsg = JSON.parse(ws.sent[1] ?? "{}") as {
    type?: string;
    payload?: { playerId?: string; name?: string; game?: string };
  };
  c.check(
    joinMsg.type === "join" &&
      joinMsg.payload?.playerId === "p1" &&
      joinMsg.payload?.name === "Ada" &&
      joinMsg.payload?.game === "gomoku",
    "join uses stored name and game slug",
  );

  client.close();
  c.check(ws.closeCalls.some((row) => row.code === 1000), "close uses code 1000");
  c.check(closes === 0, "close() bumps generation so the socket onClose is ignored");
}

c.section("http fallback when the socket never opens");
{
  reset();
  const client = new OnlineRoomClient("gomoku");
  let opens = 0;
  let closes = 0;
  const rooms: unknown[] = [];
  client.connect("gomoku:zyx987", {
    onOpen: () => {
      opens += 1;
    },
    onClose: () => {
      closes += 1;
    },
    onRoom: (p) => {
      rooms.push(p);
    },
  });
  const ws = lastSocket();
  ws.close(4000, "fail");
  c.check(opens === 1, "never-opened socket falls back to HTTP and onOpen");
  c.check(closes === 0, "never-opened fail does not emit onClose before HTTP");
  c.check(client.isOpen === true && client.readyState === 1, "HTTP mode reports open");

  fetchImpl = (_url, init) => {
    if ((init?.method ?? "GET").toUpperCase() === "POST") {
      return {
        ok: true,
        body: {
          messages: [{ type: "room", payload: { players: [], config: { size: 15 }, phase: "lobby" } }],
        },
      };
    }
    return { ok: true, body: { messages: [] } };
  };
  client.join({ playerId: "agent-1", name: "Bot" });
  await tick(20);
  const post = fetchCalls.find((row) => row.method === "POST");
  const posted = post?.body ? (JSON.parse(post.body) as { type?: string; payload?: { playerId?: string } }) : null;
  c.check(Boolean(post?.url.includes("playerId=agent-1")), "HTTP send hits mailbox with playerId");
  c.check(posted?.type === "join" && posted.payload?.playerId === "agent-1", "HTTP join body");
  c.check(rooms.length === 1, "HTTP envelope messages dispatch");

  client.close();
  await tick(0);
}

c.section("opened socket that drops once retries WS, not HTTP");
{
  reset();
  const client = new OnlineRoomClient("gomoku");
  let opens = 0;
  let closes = 0;
  client.connect("gomoku:retry1", {
    onOpen: () => {
      opens += 1;
    },
    onClose: () => {
      closes += 1;
    },
  });
  lastSocket().open();
  lastSocket().close(4000, "drop");
  c.check(opens === 1 && closes === 1, "first drop after open emits onClose");
  c.check(fetchCalls.length === 0, "first drop does not start HTTP");
  await tick(900);
  c.check(MockSocket.instances.length === 2, "retries a new WebSocket after 800ms");
  c.check(fetchCalls.length === 0, "retry is still WebSocket");
  client.close();
}

c.finish();
