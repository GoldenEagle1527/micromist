import { EXPLOSION_DELAY_MAX_MS } from "./config";
import { formatRoomId, playUrl } from "../multiplayer";
import type { LegalAction, ToolBody, YouView } from "./mcp-session-state";

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function readLegalActions(value: unknown): LegalAction[] {
  if (!Array.isArray(value)) return [];
  const out: LegalAction[] = [];
  for (const item of value) {
    const rec = asRecord(item);
    if (!rec || rec.type !== "move") continue;
    if (typeof rec.row !== "number" || typeof rec.col !== "number") continue;
    if (!Number.isInteger(rec.row) || !Number.isInteger(rec.col)) continue;
    out.push({ type: "move", row: rec.row, col: rec.col });
  }
  return out;
}

export function readYou(value: Record<string, unknown>): YouView {
  const seat = typeof value.seat === "string" ? value.seat : "spectator";
  const color = value.color === "red" || value.color === "blue" ? value.color : null;
  return {
    playerId: typeof value.playerId === "string" ? value.playerId : "",
    name: typeof value.name === "string" ? value.name : "",
    seat,
    role: typeof value.role === "string" ? value.role : "spectator",
    kind: value.kind === "agent" ? "agent" : "human",
    color,
  };
}

export function parseMatchConfig(input: unknown): ToolBody | string {
  const rec = asRecord(input);
  if (!rec) return "config object required";
  const { boardSize, winMode, winParam, hostColor, explosionDelayMs } = rec;
  if (boardSize !== 9 && boardSize !== 11 && boardSize !== 13) {
    return "boardSize must be 9, 11, or 13";
  }
  if (winMode !== "annihilation" && winMode !== "steps" && winMode !== "area") {
    return "winMode must be annihilation, steps, or area";
  }
  if (typeof winParam !== "number" || !Number.isInteger(winParam) || winParam < 1) {
    return "winParam must be an integer >= 1";
  }
  if (hostColor !== "red" && hostColor !== "blue") return "hostColor must be red or blue";
  if (
    explosionDelayMs !== undefined &&
    (typeof explosionDelayMs !== "number" ||
      !Number.isInteger(explosionDelayMs) ||
      explosionDelayMs < 0 ||
      explosionDelayMs > EXPLOSION_DELAY_MAX_MS)
  ) {
    return "explosionDelayMs must be an integer 0–1000";
  }
  return {
    boardSize,
    winMode,
    winParam,
    hostColor,
    explosionDelayMs: explosionDelayMs === undefined ? 0 : explosionDelayMs,
  };
}

export function explosiveChessPlayUrl(origin: string, roomCode: string): string {
  const id = roomCode.includes(":") ? roomCode : formatRoomId("explosive-chess", roomCode);
  return playUrl(origin, id) ?? `${new URL(origin).origin}/play/explosive-chess?room=${id}`;
}
