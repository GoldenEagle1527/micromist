/**
 * GameSession facade. Chrome / board / match / room live in play-*.ts.
 * Do not grow this class; put a new reason-to-change in the matching module.
 */
import type { GameAction, GamePlayModule, GameSession, GameSnapshot, SessionContext } from "../../platform/play";
import { roomIdForGame } from "../../../shared/multiplayer";
import { bindBoard, destroyGrid } from "./play-board";
import { snapshot } from "./play-chrome";
import {
  clickCell,
  emit,
  goMenu,
  hydrate,
  persist,
  reshuffle,
  resumeLocal,
  setPreset,
  startLocal,
} from "./play-match";
import { claimPlayer, enterRoom, leaveRoom, syncRoom } from "./play-room";
import { createPlayState, type ChromaPlayState } from "./play-state";
import { SLUG } from "./progress";
import "./chroma-slide.css";

class ChromaSession implements GameSession {
  private readonly s: ChromaPlayState;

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
    if (syncRoom(this.s)) return;
    emit(this.s);
  }

  destroy(): void {
    persist(this.s);
    leaveRoom(this.s, false);
    this.s.listeners.clear();
    destroyGrid(this.s);
  }

  choose(itemId: string): void {
    if (itemId === "claim-player") {
      claimPlayer(this.s);
      return;
    }
    if (this.s.roomCode) return;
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
    if (id === "preset" && typeof value === "string") {
      setPreset(this.s, value);
    }
  }

  dispatch(action: GameAction): void {
    const id = action.type === "ui" && typeof action.id === "string" ? action.id : action.type;
    if (id === "start" || id === "new-game") {
      startLocal(this.s);
      return;
    }
    if (id === "resume") {
      resumeLocal(this.s);
      return;
    }
    if (id === "reshuffle") {
      reshuffle(this.s);
      return;
    }
    if (id === "setup") {
      goMenu(this.s, false);
      return;
    }
    if (id === "play-again") {
      goMenu(this.s, true);
      return;
    }
    if (id === "dismiss-win" || id === "dismiss-dialog") {
      this.s.dialog = undefined;
      emit(this.s);
      return;
    }
    if (id === "leave-room") {
      leaveRoom(this.s, true);
      return;
    }
    if (action.type === "claim-seat" || id === "claim-player") {
      claimPlayer(this.s);
      return;
    }
    if (action.type === "move" && typeof action.index === "number") {
      clickCell(this.s, action.index);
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
  createSession: (ctx) => new ChromaSession(ctx),
};
