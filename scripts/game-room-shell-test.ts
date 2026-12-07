/**
 * GameRoom shell modules: persist, join/claim, wire, HTTP mailbox, recycle.
 * Run: npm run test:room-shell
 */
import type { GameRoomAdapter } from "../worker/multiplayer/adapter";
import { emptyRoomCore, type RoomCore, type RoomHooks } from "../worker/multiplayer/room-core";
import { handleRoomHttp, applyRoomName } from "../worker/multiplayer/room-http";
import { roomPayload, welcomeBody } from "../worker/multiplayer/room-io";
import { handleClaimSeat, handleJoin } from "../worker/multiplayer/room-join";
import { anySeatedPlayerConnected, handleDisconnect, recycleRoom } from "../worker/multiplayer/room-lifecycle";
import { applyPersistedRoom, buildPersistedRoom } from "../worker/multiplayer/room-persist";
import { handleWire, parseWireText } from "../worker/multiplayer/room-wire";
import { assignAutoSeat } from "../worker/multiplayer/seating";
import type { PlayerRecord, RoomSocket, SessionAttachment } from "../worker/multiplayer/types";
import { createChecker } from "./lib/checks";

const c = createChecker();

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

function adapter(partial: Partial<GameRoomAdapter> = {}): GameRoomAdapter {
  return {
    slug: "test",
    explicitSeating: true,
    getPublicConfig: () => ({ size: 8 }),
    hostSeat: () => "red",
    onRecycle: () => undefined,
    onReclaimSync: () => undefined,
    tryStartGame: () => undefined,
    onSetConfig: () => true,
    onMessage: () => false,
    serialize: () => ({ blob: 1 }),
    hydrate: () => undefined,
    ...partial,
  };
}

function sock(): RoomSocket & { frames: { type: string; payload: Record<string, unknown> }[] } {
  const frames: { type: string; payload: Record<string, unknown> }[] = [];
  const s: RoomSocket & { frames: typeof frames } = {
    frames,
    send(data) {
      frames.push(JSON.parse(data) as { type: string; payload: Record<string, unknown> });
    },
    serializeAttachment() {
      /* test double */
    },
  };
  return s;
}

function hooks(extra: Partial<RoomHooks> = {}): RoomHooks {
  return {
    persist: () => undefined,
    ensureAdapter: () => undefined,
    recycle: () => undefined,
    ...extra,
  };
}

function roomWith(adapterImpl: GameRoomAdapter, gameSlug = "gomoku"): RoomCore {
  const room = emptyRoomCore();
  room.gameSlug = gameSlug;
  room.roomCode = "abc123";
  room.adapter = adapterImpl;
  return room;
}

c.section("assignAutoSeat");
{
  const empty: PlayerRecord[] = [];
  const first = assignAutoSeat({ playerId: "a", hostPreferred: "red", players: empty });
  c.check(first.seat === "red" && first.role === "host", "empty room gives host the preferred seat");
  const host = person({ playerId: "a", seat: "red", role: "host" });
  const guest = assignAutoSeat({ playerId: "b", hostPreferred: "red", players: [host] });
  c.check(guest.seat === "blue" && guest.role === "guest", "second id takes the other color");
  const both = [
    person({ playerId: "a", seat: "red", role: "host" }),
    person({ playerId: "b", seat: "blue", role: "guest" }),
  ];
  const spec = assignAutoSeat({ playerId: "c", hostPreferred: "red", players: both });
  c.check(spec.seat === "spectator" && spec.role === "spectator", "third id watches");
}

c.section("persist snapshot");
{
  const room = roomWith(adapter());
  room.hostId = "a";
  room.phase = "playing";
  room.players.set("a", person({ playerId: "a", seat: "red", role: "host", connected: true, ready: true }));
  const snap = buildPersistedRoom(room);
  c.check(snap?.v === 1 && snap.gameSlug === "gomoku" && snap.hostId === "a", "snapshot keeps game and host");
  c.check(snap?.players[0]?.connected === false && snap.players[0]?.ready === false, "presence is not stored");
  c.check(JSON.stringify(snap?.adapter) === JSON.stringify({ blob: 1 }), "adapter blob is stored");

  const woke = emptyRoomCore();
  applyPersistedRoom(woke, snap ?? undefined);
  c.check(woke.phase === "playing" && woke.hostId === "a", "restore phase and host");
  c.check(woke.players.get("a")?.connected === false, "restored seats start offline");
  c.check(buildPersistedRoom(emptyRoomCore()) === null, "unknown game does not persist");
}

c.section("join and reclaim");
{
  const starts: string[] = [];
  const seated: boolean[] = [];
  const room = roomWith(
    adapter({
      tryStartGame: () => starts.push("start"),
      onSeated: (_ws, _p, info) => seated.push(info.reclaimed),
    }),
  );
  const a = sock();
  handleJoin(room, a, { playerId: "host", name: "Ada", kind: "agent" }, hooks());
  c.check(room.hostId === "host", "first join is config host");
  c.check(room.players.get("host")?.seat === "spectator", "explicit seating joins as spectator");
  c.check(a.frames[0]?.type === "welcome" && a.frames[0].payload.canConfig === true, "welcome canConfig follows hostId");
  c.check(seated[0] === false, "first join is not a reclaim");

  const again = sock();
  handleJoin(room, again, { playerId: "host", name: "Ada2" }, hooks());
  c.check(room.players.get("host")?.name === "Ada2", "reclaim updates the name");
  c.check(seated[1] === true, "same playerId is reclaimed");
}

{
  const room = roomWith(adapter());
  const first = sock();
  handleJoin(room, first, { playerId: "host", kind: "agent" }, hooks());
  const again = sock();
  handleJoin(room, again, { playerId: "host" }, hooks());
  c.check(room.players.get("host")?.kind === "agent", "omitted kind on reclaim keeps agent");
  c.check(room.players.get("host")?.seat === "spectator", "reconnect reclaims spectator as well as red and blue");
}

{
  const room = roomWith(adapter(), "gomoku");
  const ws = sock();
  handleJoin(room, ws, { playerId: "x", game: "chroma-slide" }, hooks());
  c.check(
    ws.frames.some((f) => f.type === "error" && String(f.payload.message).includes("gomoku")),
    "join with the wrong game is rejected",
  );
}

c.section("claim_seat");
{
  const started: string[] = [];
  const room = roomWith(adapter({ tryStartGame: () => started.push("go") }));
  const ws = sock();
  handleJoin(room, ws, { playerId: "host" }, hooks());
  handleClaimSeat(room, ws, { seat: "red" }, hooks());
  c.check(room.players.get("host")?.seat === "red" && room.players.get("host")?.role === "host", "creator claims red as host");
  c.check(
    ws.frames.some((f) => f.type === "seated" && f.payload.canConfig === true),
    "seated canConfig follows hostId, not the color",
  );
  c.check(started.length >= 1, "claiming a seat in lobby asks the adapter to start");

  const guest = sock();
  handleJoin(room, guest, { playerId: "guest" }, hooks());
  handleClaimSeat(room, guest, { seat: "red" }, hooks());
  c.check(
    guest.frames.some((f) => f.type === "error" && f.payload.message === "Seat taken"),
    "a reserved seat cannot be claimed",
  );
}

c.section("wire");
{
  c.check(parseWireText("{").ok === false, "invalid JSON");
  c.check(parseWireText(JSON.stringify({ payload: {} })).ok === false, "missing type");
  const parsed = parseWireText(JSON.stringify({ type: "join", payload: { playerId: "a" } }));
  c.check(parsed.ok && parsed.type === "join", "join parses");

  const room = roomWith(adapter({ onSetConfig: () => false }));
  const ws = sock();
  handleJoin(room, ws, { playerId: "host" }, hooks());
  handleWire(room, ws, "set_config", { rules: "classic" }, hooks());
  c.check(
    ws.frames.some((f) => f.type === "error" && f.payload.message === "Config not supported"),
    "host set_config can be rejected by the adapter",
  );

  const guest = sock();
  handleJoin(room, guest, { playerId: "guest" }, hooks());
  handleWire(room, guest, "set_config", {}, hooks());
  c.check(
    guest.frames.some((f) => f.type === "error" && f.payload.message === "Only host can set config"),
    "guest cannot set config",
  );

  handleWire(room, guest, "nope", {}, hooks());
  c.check(
    guest.frames.some((f) => f.type === "error" && f.payload.message === "Unknown type: nope"),
    "unknown types error",
  );
}

c.section("http mailbox");
{
  const room = roomWith(adapter());
  const missing = await handleRoomHttp(
    room,
    new Request("https://x/room/gomoku:abc"),
    new URL("https://x/room/gomoku:abc"),
    hooks(),
  );
  c.check(missing.status === 400, "GET without playerId is 400");

  const resume = await handleRoomHttp(
    room,
    new Request("https://x/room/gomoku:abc?playerId=p1"),
    new URL("https://x/room/gomoku:abc?playerId=p1"),
    hooks(),
  );
  const resumeBody = (await resume.json()) as { resume?: boolean };
  c.check(resume.status === 200 && resumeBody.resume === true, "GET with unknown playerId asks to resume");

  applyRoomName(room, "/ws/explosive-chess:zz99");
  c.check(room.gameSlug === "explosive-chess" && room.roomCode === "zz99", "path sets game and code");
}

c.section("disconnect recycle");
{
  let recycled = 0;
  const room = roomWith(
    adapter({
      onRecycle: () => {
        recycled += 1;
      },
    }),
  );
  const ws = sock();
  handleJoin(room, ws, { playerId: "host" }, hooks());
  handleClaimSeat(room, ws, { seat: "red" }, hooks());
  c.check(anySeatedPlayerConnected(room) === true, "claimed seat is connected");
  handleDisconnect(room, ws, hooks({ recycle: () => recycled++ }));
  c.check(recycled === 1, "last seated disconnect recycles");
  c.check(room.players.get("host")?.connected === false || !room.players.has("host"), "recycle or mark offline");

  const room2 = roomWith(adapter());
  const a = sock();
  handleJoin(room2, a, { playerId: "host" }, hooks());
  handleClaimSeat(room2, a, { seat: "red" }, hooks());
  await recycleRoom(room2, async () => undefined);
  c.check(room2.players.size === 0 && room2.hostId === null && room2.phase === "lobby", "recycle clears the roster");
  c.check(
    a.frames.some((f) => f.type === "room_closed"),
    "recycle tells leftover sockets",
  );
}

c.section("room payload");
{
  const room = roomWith(adapter());
  room.players.set("spec", person({ playerId: "spec", seat: "spectator", role: "spectator", connected: false }));
  room.players.set("red", person({ playerId: "red", seat: "red", role: "host", connected: false }));
  const payload = roomPayload(room);
  c.check(
    payload.players.some((p) => p.playerId === "red") && !payload.players.some((p) => p.playerId === "spec"),
    "offline spectators drop from the roster; reserved seats stay",
  );
  const body = welcomeBody(room, "red", "red", "host", "agent");
  c.check(body.canConfig === false, "welcome canConfig is false until hostId matches");
  room.hostId = "red";
  c.check(welcomeBody(room, "red", "red", "host", "agent").canConfig === true, "welcome canConfig follows hostId");
}

c.finish();
