/**
 * Pure play-shell decisions. GameShell hooks call these; tests freeze the ids.
 */
import type { Dict } from "../../i18n";
import { decorateRoom, matchFromRoom } from "./room-roster";
import type {
  ConfirmSpec,
  DialogState,
  GameSession,
  GameSnapshot,
  InvitePane,
  ParamField,
  PlayChrome,
  RecordRow,
  RecordsPane,
  RoomPane,
  ShellAction,
} from "./types";

export const DEFAULT_RECENT_SLOTS = 10;
export const DEFAULT_EMPTY_SLOT = "—";

export type SessionCall = (session: GameSession) => void;

export type CopyPhase = "idle" | "ok" | "fail";

export function sessionBlocked(roomInUrl: boolean, displayName: string | null): boolean {
  return roomInUrl && !displayName;
}

export function actionClass(kind: ShellAction["kind"]): string {
  if (kind === "primary") return "primary";
  if (kind === "danger") return "ghost";
  return "ghost";
}

export function overlayParamFields(
  snapshot: GameSnapshot,
  overrides: Record<string, string | number>,
): GameSnapshot {
  if (!snapshot.params || Object.keys(overrides).length === 0) return snapshot;
  return {
    ...snapshot,
    params: {
      fields: snapshot.params.fields.map((field) => overlayField(field, overrides)),
    },
  };
}

function overlayField(field: ParamField, overrides: Record<string, string | number>): ParamField {
  if (!(field.id in overrides)) return field;
  const next = overrides[field.id];
  if (field.type === "number") {
    const value = typeof next === "number" ? next : Number(next);
    return { ...field, value: Number.isFinite(value) ? value : field.value };
  }
  return { ...field, value: String(next) };
}

export function confirmDialog(
  pending: { id: string; confirm: ConfirmSpec } | null,
  snapshotDialog: DialogState | undefined,
): DialogState | undefined {
  if (!pending) return snapshotDialog;
  return {
    id: "confirm-action",
    title: pending.confirm.title,
    body: pending.confirm.body,
    ok: pending.confirm.ok,
    cancel: pending.confirm.cancel,
    actionId: pending.id,
  };
}

export function inviteButtonLabel(phase: CopyPhase, invite: InvitePane): string {
  if (phase === "ok") return invite.copied;
  if (phase === "fail") return invite.failed;
  return invite.line;
}

export function shareButtonLabel(phase: "idle" | "ok", room: RoomPane): string {
  if (phase === "ok") return room.copiedLabel ?? room.shareLabel ?? "";
  return room.shareLabel ?? "";
}

export function decoratedRoom(snapshot: GameSnapshot, t: Dict): RoomPane | undefined {
  return snapshot.room ? decorateRoom(snapshot.room, t) : undefined;
}

export function playChromeOf(
  snapshot: GameSnapshot,
  room: RoomPane | undefined,
  t: Dict,
): PlayChrome | undefined {
  if (snapshot.phase !== "play" || !snapshot.chrome) return undefined;
  const notice = snapshot.status?.trim();
  const match = matchFromRoom(room, t) ?? snapshot.chrome.match;
  return {
    ...snapshot.chrome,
    ...(notice ? { notice } : {}),
    ...(match ? { match } : {}),
  };
}

export function padRecentRecords(records: RecordsPane): (RecordRow | null)[] {
  const slots = records.recentSlots ?? DEFAULT_RECENT_SLOTS;
  return Array.from({ length: slots }, (_, index) => records.recent[index] ?? null);
}

export function roomActionNeedsName(id: string): boolean {
  return id === "create-room" || id === "join-room";
}
