import type { WireMsg } from "../../shared/multiplayer";
import { send } from "./room-io";
import { canConfigure, handleClaimSeat, handleJoin, requireJoined } from "./room-join";
import type { RoomCore, RoomHooks } from "./room-core";
import type { RoomSocket } from "./types";

export type ParsedWire =
  | { ok: true; type: string; payload: Record<string, unknown> }
  | { ok: false; message: string };

export function parseWireText(message: string): ParsedWire {
  let msg: WireMsg;
  try {
    msg = JSON.parse(message) as WireMsg;
  } catch {
    return { ok: false, message: "Invalid JSON" };
  }
  if (!msg || typeof msg.type !== "string") {
    return { ok: false, message: "Missing type" };
  }
  const payload = (
    msg.payload && typeof msg.payload === "object" ? msg.payload : {}
  ) as Record<string, unknown>;
  return { ok: true, type: msg.type, payload };
}

export function handleWire(
  room: RoomCore,
  ws: RoomSocket,
  type: string,
  payload: Record<string, unknown>,
  hooks: RoomHooks,
): void {
  if (type === "join") {
    handleJoin(room, ws, payload, hooks);
    return;
  }
  if (!room.adapter) {
    send(ws, "error", { message: `Unknown game: ${room.gameSlug}` });
    return;
  }
  if (type === "set_config") {
    const session = requireJoined(room, ws);
    if (!session) return;
    if (room.phase !== "lobby") {
      send(ws, "error", { message: "Config locked after start" });
      return;
    }
    if (!canConfigure(room, session)) {
      send(ws, "error", { message: "Only host can set config" });
      return;
    }
    if (!room.adapter.onSetConfig(ws, session, payload)) {
      send(ws, "error", { message: "Config not supported" });
    }
    return;
  }
  if (room.adapter.explicitSeating && (type === "claim_seat" || type === "sit")) {
    handleClaimSeat(room, ws, payload, hooks);
    return;
  }

  if (room.adapter.onMessage(ws, type, payload)) return;
  send(ws, "error", { message: `Unknown type: ${type}` });
}
