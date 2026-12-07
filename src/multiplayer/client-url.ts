import { parseRoomId } from "../../shared/multiplayer";

export function roomSocketUrl(roomId: string): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const canonical = parseRoomId(roomId)?.roomId;
  if (!canonical) {
    throw new Error("Room id must be game:code");
  }
  return `${protocol}//${window.location.host}/ws/${encodeURIComponent(canonical)}`;
}

export function roomHttpUrl(roomId: string, playerId?: string): string {
  const canonical = parseRoomId(roomId)?.roomId;
  if (!canonical) {
    throw new Error("Room id must be game:code");
  }
  const path = `${window.location.origin}/room/${encodeURIComponent(canonical)}`;
  if (!playerId) return path;
  return `${path}?playerId=${encodeURIComponent(playerId)}`;
}
