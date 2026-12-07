/**
 * GameSession facade. Chrome / board / match / room live in play-*.ts.
 * Do not grow this class; put a new reason-to-change in the matching module.
 */
import type { GameAction, GamePlayModule, GameSession, GameSnapshot, SessionContext } from "../../platform/play";
import { bindBoard, clearMoveLock, destroyBoard } from "./play-board";
import { snapshot } from "./play-chrome";
import {
  backToSetup,
  hydrate,
  persistLocal,
  restartLocal,
  resumeLocal,
  setPlayParam,
  startLocalGame,
} from "./play-match";
import {
  claimSeat,
  createRoom,
  joinRoom,
  leaveRoom,
  reconnectRoom,
  rematchRoom,
  syncRoomFromContext,
} from "./play-room";
import { createPlayState, type ExplosivePlayState } from "./play-state";
import "./explosive-chess.css";

class ExplosiveSession implements GameSession {
  private readonly s: ExplosivePlayState;

  constructor(ctx: SessionContext) {
    this.s = createPlayState(ctx);
    hydrate(this.s);
  }

  subscribe(listener: () => void): () => void {
    this.s.listeners.add(listener);
    return () => {
      this.s.listeners.delete(listener);
    };
  }

  syncContext(): void {
    syncRoomFromContext(this.s);
  }

  destroy(): void {
    persistLocal(this.s);
    this.s.intentionalLeave = true;
    clearMoveLock(this.s);
    this.s.client?.close();
    this.s.client = null;
    destroyBoard(this.s);
    this.s.listeners.clear();
  }

  choose(itemId: string): void {
    if (itemId === "start" || itemId === "new-game") startLocalGame(this.s);
    if (itemId === "resume") resumeLocal(this.s);
  }

  back(): void {
    if (this.s.phase === "play") {
      backToSetup(this.s);
      return;
    }
    if (this.s.roomCode) leaveRoom(this.s);
  }

  setParam(id: string, value: string | number): void {
    setPlayParam(this.s, id, value);
  }

  dispatch(action: GameAction): void {
    const id = action.type === "ui" && typeof action.id === "string" ? action.id : action.type;
    if (id === "start" || id === "new-game") {
      startLocalGame(this.s);
      return;
    }
    if (id === "resume") {
      resumeLocal(this.s);
      return;
    }
    if (id === "dismiss-dialog") {
      return;
    }
    if (id === "restart") {
      restartLocal(this.s);
      return;
    }
    if (id === "setup" || id === "back-setup") {
      backToSetup(this.s);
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
    if (id === "leave-room") {
      leaveRoom(this.s);
      return;
    }
    if (id === "reconnect") {
      reconnectRoom(this.s);
      return;
    }
    if (id === "surrender") {
      this.s.client?.surrender();
      return;
    }
    if (id === "rematch") {
      rematchRoom(this.s);
      return;
    }
    if (action.type === "claim-seat" && (action.id === "red" || action.id === "blue")) {
      claimSeat(this.s, action.id);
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
  createSession: (ctx) => new ExplosiveSession(ctx),
};
