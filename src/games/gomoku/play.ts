/**
 * GameSession facade. Chrome / board / match / room live in play-*.ts.
 * Do not grow this class; put a new reason-to-change in the matching module.
 */
import type { GameAction, GamePlayModule, GameSession, GameSnapshot, SessionContext } from "../../platform/play";
import { roomIdForGame } from "../../../shared/multiplayer";
import { bindBoard, destroyGrid } from "./play-board";
import { snapshot } from "./play-chrome";
import {
  clearAi,
  doRestart,
  goMenu,
  hydrate,
  onDismissDialog,
  onPointClick,
  onUndo,
  persist,
  resumeLocal,
  setMenuParam,
  startLocal,
} from "./play-match";
import { createRoom, enterRoom, joinRoom, leaveRoom, syncRoom } from "./play-room";
import { SLUG, createPlayState, type GomokuPlayState } from "./play-state";
import "./gomoku.css";

class GomokuSession implements GameSession {
  private readonly s: GomokuPlayState;

  constructor(ctx: SessionContext) {
    this.s = createPlayState(ctx);
    const room = roomIdForGame(ctx.search.get("room") ?? "", SLUG);
    if (room) {
      enterRoom(this.s, room);
      return;
    }
    hydrate(this.s);
  }

  subscribe(listener: () => void): () => void {
    this.s.listeners.add(listener);
    return () => {
      this.s.listeners.delete(listener);
    };
  }

  syncContext(): void {
    syncRoom(this.s);
  }

  destroy(): void {
    persist(this.s);
    clearAi(this.s);
    leaveRoom(this.s, false);
    destroyGrid(this.s);
    this.s.listeners.clear();
  }

  choose(itemId: string): void {
    if (itemId === "start" || itemId === "new-game") startLocal(this.s);
    if (itemId === "resume") resumeLocal(this.s);
  }

  back(): void {
    if (this.s.roomCode) {
      leaveRoom(this.s, true);
      return;
    }
    goMenu(this.s, false);
  }

  setParam(id: string, value: string | number): void {
    setMenuParam(this.s, id, value);
  }

  dispatch(action: GameAction): void {
    const id = action.type === "ui" && typeof action.id === "string" ? action.id : action.type;
    if (id === "start" || id === "new-game") {
      if (this.s.settings.opponent === "online") createRoom(this.s);
      else startLocal(this.s);
      return;
    }
    if (id === "resume") {
      resumeLocal(this.s);
      return;
    }
    if (id === "create-room") {
      createRoom(this.s);
      return;
    }
    if (id === "join-room") {
      joinRoom(this.s);
      return;
    }
    if (id === "undo") {
      onUndo(this.s);
      return;
    }
    if (id === "undo-accept") {
      this.s.client?.respondUndo(true);
      return;
    }
    if (id === "restart") {
      doRestart(this.s);
      return;
    }
    if (id === "setup") {
      goMenu(this.s, false);
      return;
    }
    if (id === "surrender") {
      this.s.client?.surrender();
      return;
    }
    if (id === "rematch") {
      this.s.client?.rematch();
      return;
    }
    if (id === "leave-room") {
      leaveRoom(this.s, true);
      return;
    }
    if (id === "dismiss-dialog") {
      onDismissDialog(this.s);
      return;
    }
    if (action.type === "claim-seat" && (action.id === "red" || action.id === "blue")) {
      this.s.client?.claimSeat(action.id);
      return;
    }
    if (action.type === "move" && typeof action.index === "number") {
      onPointClick(this.s, action.index);
    }
  }

  bindBoard(host: HTMLElement) {
    return bindBoard(this.s, host);
  }

  snapshot(): GameSnapshot {
    return snapshot(this.s);
  }
}

export const playModule: GamePlayModule = {
  createSession: (ctx) => new GomokuSession(ctx),
};
