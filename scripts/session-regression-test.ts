/**
 * Characterization tests for GameSession facades.
 * Freeze action / param ids and menu→play / ?room= behavior without a DOM.
 * Run: npm run test:session
 */
import "./lib/node-browser-stubs.ts";
import type { GameSession, GameSnapshot, SessionContext } from "../src/platform/play";
import { playModule as play2048 } from "../src/games/2048/play";
import { playModule as playChroma } from "../src/games/chroma-slide/play";
import { playModule as playGomoku } from "../src/games/gomoku/play";
import { playModule as playExplosive } from "../src/games/explosive-chess/play";
import { createChecker } from "./lib/checks";

const c = createChecker();

function ctx(opts?: { locale?: "zh" | "en"; room?: string; origin?: string }): SessionContext {
  let search = new URLSearchParams(opts?.room ? { room: opts.room } : {});
  return {
    locale: opts?.locale ?? "zh",
    path: "/play/test",
    origin: opts?.origin ?? "https://test.local",
    get search() {
      return search;
    },
    setSearch(next, _opts) {
      search = new URLSearchParams(next);
    },
  };
}

function actionIds(snap: GameSnapshot): string[] {
  return (snap.actions ?? []).map((row) => row.id);
}

function paramIds(snap: GameSnapshot): string[] {
  return (snap.params?.fields ?? []).map((row) => row.id);
}

function same(got: string[], want: string[]): boolean {
  return got.length === want.length && got.every((id, i) => id === want[i]);
}

function checkIds(okLabel: string, got: string[], want: string[]): void {
  c.check(same(got, want), okLabel, got.join(",") || "(none)");
}

function runGame(
  name: string,
  create: (sessionCtx: SessionContext) => GameSession,
  body: (session: GameSession, sessionCtx: SessionContext) => void,
): void {
  const sessionCtx = ctx();
  const session = create(sessionCtx);
  try {
    body(session, sessionCtx);
  } finally {
    session.destroy();
  }
  void name;
}

c.section("2048");
runGame("2048", play2048.createSession, (session) => {
  const menu = session.snapshot();
  c.check(menu.phase === "menu", "menu phase");
  checkIds("menu actions", actionIds(menu), ["start"]);
  checkIds("menu params", paramIds(menu), []);
  session.choose("start");
  const play = session.snapshot();
  c.check(play.phase === "play", "start → play");
  checkIds("play actions", actionIds(play), ["new-game", "setup"]);
  session.dispatch({ type: "ui", id: "setup" });
  c.check(session.snapshot().phase === "menu", "setup → menu");
  session.setParam("ignored", 1);
  session.destroy();
});

c.section("chroma-slide");
runGame("chroma", playChroma.createSession, (session) => {
  const menu = session.snapshot();
  c.check(menu.phase === "menu", "menu phase");
  checkIds("menu actions", actionIds(menu), ["start"]);
  checkIds("menu params", paramIds(menu), ["preset"]);
  session.choose("start");
  const play = session.snapshot();
  c.check(play.phase === "play", "start → play");
  checkIds("play actions", actionIds(play), ["reshuffle", "setup"]);
  session.setParam("preset", "hard");
  session.dispatch({ type: "ui", id: "setup" });
  c.check(session.snapshot().params?.fields[0]?.value === "hard", "preset sticks after setup");
});
{
  const sessionCtx = ctx({ room: "chroma-slide:abcd12" });
  const session = playChroma.createSession(sessionCtx);
  try {
    const snap = session.snapshot();
    c.check(snap.room != null, "room query yields room pane");
    checkIds("room actions", actionIds(snap), ["leave-room"]);
    c.check(snap.phase === "menu", "connecting room stays menu until live");
  } finally {
    session.destroy();
  }
}

c.section("gomoku");
runGame("gomoku", playGomoku.createSession, (session) => {
  const menu = session.snapshot();
  c.check(menu.phase === "menu", "menu phase");
  checkIds("menu actions", actionIds(menu), ["start"]);
  checkIds("ai menu params", paramIds(menu), ["mode", "difficulty", "humanColor", "rules"]);
  session.choose("start");
  const play = session.snapshot();
  c.check(play.phase === "play", "start → play");
  checkIds("play actions", actionIds(play), ["undo", "restart", "setup"]);
  session.dispatch({ type: "move", index: 112 });
  session.dispatch({ type: "ui", id: "setup" });
  checkIds("menu with save", actionIds(session.snapshot()), ["new-game", "resume"]);
  session.choose("resume");
  c.check(session.snapshot().phase === "play", "resume → play");
  session.dispatch({ type: "ui", id: "setup" });
  session.setParam("mode", "online");
  const onlineMenu = session.snapshot();
  c.check(onlineMenu.phase === "menu", "setup → menu");
  checkIds("online menu actions", actionIds(onlineMenu), ["create-room", "join-room"]);
  checkIds("online menu params", paramIds(onlineMenu), ["mode", "rules", "joinCode"]);
});
{
  const sessionCtx = ctx({ room: "gomoku:abcd12" });
  const session = playGomoku.createSession(sessionCtx);
  try {
    const snap = session.snapshot();
    c.check(snap.room != null, "room query yields room pane");
    c.check(actionIds(snap).includes("leave-room"), "room has leave-room", actionIds(snap).join(","));
  } finally {
    session.destroy();
  }
}

c.section("explosive-chess");
runGame("explosive", playExplosive.createSession, (session) => {
  const menu = session.snapshot();
  c.check(menu.phase === "menu", "menu phase");
  checkIds("menu actions", actionIds(menu), ["start"]);
  checkIds("ai menu params", paramIds(menu), [
    "mode",
    "boardSize",
    "winMode",
    "explosionDelayMs",
    "difficulty",
    "redOwner",
  ]);
  session.choose("start");
  const play = session.snapshot();
  c.check(play.phase === "play", "start → play");
  checkIds("play actions", actionIds(play), ["setup", "restart"]);
  session.dispatch({ type: "ui", id: "setup" });
  session.setParam("mode", "online");
  const onlineMenu = session.snapshot();
  checkIds("online menu actions", actionIds(onlineMenu), ["create-room", "join-room"]);
  checkIds("online menu params", paramIds(onlineMenu), [
    "mode",
    "boardSize",
    "winMode",
    "explosionDelayMs",
    "hostColor",
    "joinCode",
  ]);
});
{
  const sessionCtx = ctx({ room: "explosive-chess:abcd12" });
  const session = playExplosive.createSession(sessionCtx);
  try {
    const snap = session.snapshot();
    c.check(snap.room != null, "room query yields room pane");
    c.check(actionIds(snap).includes("leave-room"), "room has leave-room", actionIds(snap).join(","));
  } finally {
    session.destroy();
  }
}

c.finish();
