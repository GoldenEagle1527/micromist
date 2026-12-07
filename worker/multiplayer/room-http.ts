import { parseRoomId } from "../../shared/multiplayer";
import { HTTP_STALE_MS, HttpMailbox } from "./http-mailbox";
import { handleDisconnect } from "./room-lifecycle";
import { handleWire } from "./room-wire";
import { broadcastRoom } from "./room-io";
import type { RoomCore, RoomHooks } from "./room-core";

export function applyRoomName(room: RoomCore, pathname: string): void {
  const match = pathname.match(/\/(?:ws|room)\/([^/]+)$/);
  if (!match?.[1]) return;
  const parsed = parseRoomId(match[1]);
  if (parsed) {
    room.gameSlug = parsed.game;
    room.roomCode = parsed.code;
  }
}

export function ensureHttpMailbox(room: RoomCore, playerId: string): HttpMailbox {
  let box = room.httpByPlayer.get(playerId);
  if (!box) {
    box = new HttpMailbox();
    room.httpByPlayer.set(playerId, box);
  }
  touchHttp(room, playerId, box);
  return box;
}

export function touchHttp(room: RoomCore, playerId: string, box: HttpMailbox): void {
  box.lastSeen = Date.now();
  const player = room.players.get(playerId);
  if (player && !player.connected) {
    player.connected = true;
    broadcastRoom(room);
  }
}

export function sweepHttpStale(room: RoomCore, hooks: RoomHooks): void {
  const now = Date.now();
  for (const [playerId, box] of [...room.httpByPlayer]) {
    if (now - box.lastSeen <= HTTP_STALE_MS) continue;
    if (!room.sessions.has(box) && !box.attachment?.playerId) {
      room.httpByPlayer.delete(playerId);
      box.close();
      continue;
    }
    handleDisconnect(room, box, hooks);
  }
}

export async function handleRoomHttp(
  room: RoomCore,
  request: Request,
  url: URL,
  hooks: RoomHooks,
): Promise<Response> {
  if (request.method === "GET") {
    const playerId = url.searchParams.get("playerId")?.trim() ?? "";
    if (!playerId) {
      return Response.json({ error: "playerId required" }, { status: 400 });
    }
    const box = room.httpByPlayer.get(playerId);
    if (!box) {
      return Response.json({ resume: true, messages: [] }, { headers: { "cache-control": "no-store" } });
    }
    touchHttp(room, playerId, box);
    return Response.json(
      { messages: box.drainParsed() },
      { headers: { "cache-control": "no-store" } },
    );
  }

  if (request.method !== "POST") {
    return new Response("Expected GET or POST", { status: 405 });
  }

  let body: { type?: unknown; payload?: unknown };
  try {
    body = (await request.json()) as { type?: unknown; payload?: unknown };
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const type = typeof body.type === "string" ? body.type : "";
  if (!type) {
    return Response.json({ error: "Missing type" }, { status: 400 });
  }
  const payload = (
    body.payload && typeof body.payload === "object" ? body.payload : {}
  ) as Record<string, unknown>;
  const fromQuery = url.searchParams.get("playerId")?.trim() ?? "";
  const fromPayload = typeof payload.playerId === "string" ? payload.playerId.trim() : "";
  const playerId = fromPayload || fromQuery;
  if (!playerId) {
    return Response.json({ error: "playerId required" }, { status: 400 });
  }

  if (type !== "join" && !room.httpByPlayer.has(playerId)) {
    return Response.json(
      { resume: true, messages: [] },
      { headers: { "cache-control": "no-store" } },
    );
  }

  const box = ensureHttpMailbox(room, playerId);
  handleWire(room, box, type, payload, hooks);
  return Response.json(
    { messages: box.drainParsed() },
    { headers: { "cache-control": "no-store" } },
  );
}
