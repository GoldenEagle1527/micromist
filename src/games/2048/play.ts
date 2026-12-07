/**
 * GameSession facade. Chrome / board / match live in play-*.ts.
 * Do not grow this class; put a new reason-to-change in the matching module.
 */
import type { GameAction, GamePlayModule, GameSession, GameSnapshot, SessionContext } from "../../platform/play";
import { bindBoard, destroyGrid } from "./play-board";
import { snapshot } from "./play-chrome";
import { emit, goMenu, hydrate, persist, resumeLocal, startLocal, tryMove } from "./play-match";
import { createPlayState, type Game2048PlayState } from "./play-state";

class Game2048Session implements GameSession {
  private readonly s: Game2048PlayState;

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
    emit(this.s);
  }

  destroy(): void {
    persist(this.s);
    this.s.listeners.clear();
    destroyGrid(this.s);
  }

  choose(itemId: string): void {
    if (itemId === "start" || itemId === "new-game") startLocal(this.s);
    if (itemId === "resume") resumeLocal(this.s);
  }

  back(): void {
    goMenu(this.s, false);
  }

  setParam(id: string, value: string | number): void {
    void id;
    void value;
  }

  dispatch(action: GameAction): void {
    const id = action.type === "ui" && typeof action.id === "string" ? action.id : action.type;
    if (id === "start" || id === "new-game" || id === "play-again") {
      startLocal(this.s);
      return;
    }
    if (id === "resume") {
      resumeLocal(this.s);
      return;
    }
    if (id === "setup") {
      goMenu(this.s, false);
      return;
    }
    if (id === "dismiss-win" || id === "dismiss-dialog" || id === "continue") {
      this.s.dialog = undefined;
      emit(this.s);
      return;
    }
    if (action.type === "move" && typeof action.dir === "string") {
      const dir = action.dir;
      if (dir === "left" || dir === "right" || dir === "up" || dir === "down") {
        tryMove(this.s, dir);
      }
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
  createSession: (ctx) => new Game2048Session(ctx),
};
