/**
 * Characterization tests for play-shell logic (params, chrome, dialogs, records).
 * Run: npm run test:play-shell
 */
import { createChecker } from "./lib/checks";
import type { Dict } from "../src/i18n";
import {
  actionClass,
  confirmDialog,
  decoratedRoom,
  DEFAULT_EMPTY_SLOT,
  DEFAULT_RECENT_SLOTS,
  inviteButtonLabel,
  overlayParamFields,
  padRecentRecords,
  playChromeOf,
  roomActionNeedsName,
  sessionBlocked,
  shareButtonLabel,
} from "../src/platform/play/shell-logic";
import type { GameSnapshot, ParamField, PlayChrome, RecordsPane, RoomPane } from "../src/platform/play/types";

const c = createChecker();

const t = {
  roomYou: "you",
  roomAgent: "agent",
  roomOffline: "offline",
  roomOnline: "online",
  roomSeatEmpty: "empty",
} as Dict;

function snap(partial: Partial<GameSnapshot> = {}): GameSnapshot {
  return { phase: "menu", ...partial };
}

c.section("sessionBlocked");
c.check(sessionBlocked(true, null) === true, "room URL without name blocks");
c.check(sessionBlocked(true, "") === true, "empty name blocks");
c.check(sessionBlocked(true, "Ada") === false, "named player can enter a room");
c.check(sessionBlocked(false, null) === false, "no room query does not block");

c.section("roomActionNeedsName");
c.check(roomActionNeedsName("create-room") && roomActionNeedsName("join-room"), "create/join need a name");
c.check(!roomActionNeedsName("start") && !roomActionNeedsName("claim-red"), "other actions do not");

c.section("actionClass");
c.check(actionClass("primary") === "primary", "primary stays primary");
c.check(actionClass("danger") === "ghost", "danger uses ghost (confirm, not a red class)");
c.check(actionClass("ghost") === "ghost" && actionClass(undefined) === "ghost", "ghost / default");

c.section("overlayParamFields");
{
  const fields: ParamField[] = [
    { id: "size", label: "Size", type: "number", value: 15, min: 9, max: 19 },
    { id: "opp", label: "Opp", type: "select", value: "ai", options: [{ value: "ai", label: "AI" }] },
    { id: "note", label: "Note", type: "text", value: "hi" },
  ];
  const base = snap({ params: { fields } });
  c.check(overlayParamFields(base, {}) === base, "empty overrides keep the same object");
  const next = overlayParamFields(base, { size: "17", opp: "human", note: 3, missing: 1 });
  const out = next.params!.fields;
  c.check(out[0]!.type === "number" && out[0]!.value === 17, "number string → finite number");
  c.check(out[1]!.type === "select" && out[1]!.value === "human", "select string");
  c.check(out[2]!.type === "text" && out[2]!.value === "3", "text stringifies");
  const nan = overlayParamFields(base, { size: "nope" });
  c.check(nan.params!.fields[0]!.type === "number" && nan.params!.fields[0]!.value === 15, "NaN keeps previous number");
}

c.section("confirmDialog");
{
  const pending = {
    id: "leave",
    confirm: { title: "T", body: "B", ok: "OK", cancel: "No" },
  };
  const fromSnap = { id: "win", title: "W", body: "x", ok: "y", actionId: "dismiss-dialog" };
  const merged = confirmDialog(pending, fromSnap);
  c.check(merged?.id === "confirm-action" && merged.actionId === "leave", "pending wins and uses confirm-action");
  c.check(confirmDialog(null, fromSnap) === fromSnap, "no pending → snapshot dialog");
  c.check(confirmDialog(null, undefined) === undefined, "no dialog");
}

c.section("invite / share labels");
{
  const invite = { line: "copy me", copied: "ok", failed: "fail", text: "PROMPT" };
  c.check(inviteButtonLabel("idle", invite) === "copy me", "idle line");
  c.check(inviteButtonLabel("ok", invite) === "ok", "ok copied");
  c.check(inviteButtonLabel("fail", invite) === "fail", "fail");
  const room: RoomPane = { title: "Room", shareLabel: "Share", copiedLabel: "Copied" };
  c.check(shareButtonLabel("idle", room) === "Share", "share idle");
  c.check(shareButtonLabel("ok", room) === "Copied", "share ok");
  c.check(shareButtonLabel("ok", { title: "R", shareLabel: "Share" }) === "Share", "share ok falls back");
}

c.section("playChromeOf");
{
  const chrome: PlayChrome = {
    left: { color: "#000" },
    right: { color: "#fff" },
    active: "left",
    match: { left: { name: "snap-left" } },
  };
  const menu = playChromeOf(snap({ chrome }), undefined, t);
  c.check(menu === undefined, "menu phase has no play chrome");
  const play = snap({ phase: "play", chrome, status: "  thinking  " });
  const withNotice = playChromeOf(play, undefined, t);
  c.check(withNotice?.notice === "thinking", "status becomes capsule notice");
  c.check(withNotice?.match?.left?.name === "snap-left", "snapshot match when no room seats");

  const roomSnap = snap({
    phase: "play",
    chrome,
    room: {
      title: "R",
      roster: {
        youId: "a",
        seats: [
          { id: "red", label: "Black" },
          { id: "blue", label: "White" },
        ],
        players: [{ playerId: "a", name: "Ada", seat: "red", connected: true }],
      },
    },
  });
  const room = decoratedRoom(roomSnap, t);
  const fromRoom = playChromeOf(roomSnap, room, t);
  c.check(fromRoom?.match?.left?.name?.includes("Ada") === true, "room names override snapshot match");
  c.check(fromRoom?.match?.right?.vacant === true, "empty seat is vacant");
}

c.section("padRecentRecords");
{
  const records: RecordsPane = {
    title: "Best",
    bestLabel: "best",
    recentLabel: "recent",
    best: null,
    recent: [{ id: "1", title: "a" }],
  };
  const padded = padRecentRecords(records);
  c.check(padded.length === DEFAULT_RECENT_SLOTS, "default 10 slots");
  c.check(padded[0]?.id === "1" && padded[1] === null, "first filled, rest empty");
  c.check(DEFAULT_EMPTY_SLOT === "—", "empty slot copy is an em dash");
  c.check(padRecentRecords({ ...records, recentSlots: 3 }).length === 3, "recentSlots override");
}

c.finish();
