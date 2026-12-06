import type {
  GameAction,
  GamePlayModule,
  GameSession,
  GameSnapshot,
  PlayChrome,
  SessionContext,
} from "../../platform/play";
import { createGridBoard, type GridBoard, type GridCellPaint } from "../../platform/play/grid-board";
import boardCss from "./board-cells.css?raw";
import { clearLocalProgress, loadLocalProgress, saveLocalProgress } from "../local-persist";
import {
  SIZE,
  keyToDir,
  maxTile,
  move,
  newGame,
  parseState,
  tileClass,
  type Dir,
  type GameState,
} from "./engine";
import { game2048En, game2048Zh, type Game2048Dict } from "./i18n";
import {
  liveBestFromScore,
  loadScores,
  recordRun,
  type Game2048RunRecord,
  type Game2048Scores,
} from "./scores";

type Persist = {
  screen: "playing";
  state: GameState;
  wonDialogShown: boolean;
  startedAt: number | null;
};

const SLUG = "2048";
const CHROME_SCORE = "#f2b179";
const CHROME_BEST = "#edc22e";
const SWIPE_MIN = 36;

function dict(locale: SessionContext["locale"]): Game2048Dict {
  return locale === "zh" ? game2048Zh : game2048En;
}

function scoreChrome(score: number, best: number, over: boolean, won: boolean, resetKey: number): PlayChrome {
  let active: PlayChrome["active"] = "left";
  if (over) active = "none";
  else if (won) active = "both";
  return {
    resetKey,
    left: { color: CHROME_SCORE, value: String(score) },
    right: { color: CHROME_BEST, value: String(best) },
    active,
  };
}

function typingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || target.isContentEditable;
}

class Game2048Session implements GameSession {
  private listeners = new Set<() => void>();
  private phase: "menu" | "play" = "menu";
  private state: GameState | null = null;
  private scores: Game2048Scores = loadScores();
  private dialog: GameSnapshot["dialog"] = undefined;
  private boardHost: HTMLElement | null = null;
  private grid: GridBoard | null = null;
  private merged = new Set<number>();
  private spawnIndex: number | null = null;
  private wonDialogShown = false;
  private recordedOver = false;
  private startedAt: number | null = null;
  private matchEpoch = 0;
  private swipeStart: { x: number; y: number } | null = null;
  private readonly ctx: SessionContext;

  constructor(ctx: SessionContext) {
    this.ctx = ctx;
    this.hydrate();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  syncContext(): void {
    this.emit();
  }

  destroy(): void {
    this.listeners.clear();
    this.destroyGrid();
  }

  choose(itemId: string): void {
    if (itemId === "start") this.startLocal();
  }

  back(): void {
    this.goMenu(true);
  }

  setParam(id: string, value: string | number): void {
    void id;
    void value;
  }

  dispatch(action: GameAction): void {
    const id = action.type === "ui" && typeof action.id === "string" ? action.id : action.type;
    if (id === "start") {
      this.startLocal();
      return;
    }
    if (id === "new-game" || id === "play-again") {
      this.startLocal();
      return;
    }
    if (id === "setup") {
      this.goMenu(true);
      return;
    }
    if (id === "dismiss-win" || id === "dismiss-dialog" || id === "continue") {
      this.dialog = undefined;
      this.emit();
      return;
    }
    if (action.type === "move" && typeof action.dir === "string") {
      const dir = action.dir;
      if (dir === "left" || dir === "right" || dir === "up" || dir === "down") {
        this.tryMove(dir);
      }
    }
  }

  bindBoard(host: HTMLElement) {
    this.destroyGrid();
    this.boardHost = host;
    host.replaceChildren();
    const session = this;
    this.grid = createGridBoard(host, {
      css: boardCss,
      get size() {
        return SIZE;
      },
      paintCell: (row, col) => session.paintCell(row, col),
      isHoverValid: () => false,
    });
    this.hookBoard();
    this.paint();
    return {
      destroy: () => {
        if (this.boardHost === host) this.destroyGrid();
      },
    };
  }

  snapshot(): GameSnapshot {
    const ch = dict(this.ctx.locale);
    if (this.phase === "menu") {
      return {
        phase: "menu",
        title: ch.setupTitle,
        hint: ch.setupHint,
        actions: [{ id: "start", label: ch.start, kind: "primary" }],
        records: this.records(ch),
      };
    }

    const state = this.state;
    const best = this.scores.best?.score ?? 0;
    const over = state?.over === true;
    const won = state?.won === true;
    return {
      phase: "play",
      chrome: scoreChrome(state?.score ?? 0, best, over, won, this.matchEpoch),
      status: over ? ch.overModalTitle : undefined,
      actions: [
        {
          id: "new-game",
          label: ch.newGame,
          kind: "ghost",
          disabled: Boolean(this.dialog),
          confirm: over
            ? undefined
            : {
                title: ch.confirmNewTitle,
                body: ch.confirmNewBody,
                ok: ch.confirmOk,
                cancel: ch.confirmCancel,
              },
        },
        {
          id: "setup",
          label: ch.adjustSettings,
          kind: "ghost",
          disabled: Boolean(this.dialog),
          confirm: {
            title: ch.confirmSetupTitle,
            body: ch.confirmSetupBody,
            ok: ch.confirmOk,
            cancel: ch.confirmCancel,
          },
        },
      ],
      dialog: this.dialog,
    };
  }

  private records(ch: Game2048Dict): GameSnapshot["records"] {
    const row = (run: Game2048RunRecord, id: string, badge?: string) => ({
      id,
      title: `${ch.scoreCount(run.score)} · ${ch.maxTileLabel(run.maxTile)}`,
      meta: [ch.playedAt(run.at), run.durationMs != null ? ch.durationLabel(run.durationMs) : ""]
        .filter(Boolean)
        .join(" · "),
      badge,
    });
    return {
      title: ch.historyTitle,
      empty: ch.emptyHistory,
      groups: [
        {
          id: "best",
          label: ch.bestLabel,
          rows: this.scores.best
            ? [row(this.scores.best, `best-${this.scores.best.at}`, ch.bestLabel)]
            : [],
        },
        {
          id: "recent",
          label: ch.recentLabel,
          rows: this.scores.recent.map((run) =>
            row(run, `${run.at}-${run.score}`, run.won ? ch.winModalTitle : undefined),
          ),
        },
      ],
    };
  }

  private emit(): void {
    this.maybeRecordOver();
    this.paint();
    this.listeners.forEach((fn) => fn());
  }

  private paintCell(row: number, col: number): GridCellPaint {
    const state = this.state;
    if (!state) return {};
    const index = row * SIZE + col;
    const value = state.board[index] ?? 0;
    if (value <= 0) return {};
    const classes = [tileClass(value)];
    if (this.spawnIndex === index) classes.push("spawn");
    if (this.merged.has(index)) classes.push("merged");
    return { className: classes.join(" ") };
  }

  private hookBoard(): void {
    const grid = this.grid;
    if (!grid) return;
    const surface = grid.surface;
    surface.addEventListener("touchstart", this.onTouchStart, { passive: true });
    surface.addEventListener("touchmove", this.onTouchMove, { passive: false });
    surface.addEventListener("touchend", this.onTouchEnd);
    surface.addEventListener("touchcancel", this.onTouchCancel);
    window.addEventListener("keydown", this.onKey);
  }

  private unhookBoard(): void {
    const grid = this.grid;
    if (grid) {
      const surface = grid.surface;
      surface.removeEventListener("touchstart", this.onTouchStart);
      surface.removeEventListener("touchmove", this.onTouchMove);
      surface.removeEventListener("touchend", this.onTouchEnd);
      surface.removeEventListener("touchcancel", this.onTouchCancel);
    }
    window.removeEventListener("keydown", this.onKey);
  }

  private onKey = (event: KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (typingTarget(event.target)) return;
    if (!this.playing()) return;
    const dir = keyToDir(event.key);
    if (!dir) return;
    event.preventDefault();
    this.tryMove(dir);
  };

  private onTouchStart = (event: TouchEvent): void => {
    if (event.touches.length !== 1) {
      this.swipeStart = null;
      return;
    }
    const touch = event.touches[0];
    if (!touch) return;
    this.swipeStart = { x: touch.clientX, y: touch.clientY };
  };

  private onTouchMove = (event: TouchEvent): void => {
    const start = this.swipeStart;
    if (!start || event.touches.length !== 1) return;
    const touch = event.touches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.hypot(dx, dy) > 12) event.preventDefault();
  };

  private onTouchEnd = (event: TouchEvent): void => {
    const start = this.swipeStart;
    this.swipeStart = null;
    if (!start) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_MIN) return;
    const dir: Dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
    this.tryMove(dir);
  };

  private onTouchCancel = (): void => {
    this.swipeStart = null;
  };

  private destroyGrid(): void {
    this.unhookBoard();
    this.grid?.destroy();
    this.grid = null;
    if (this.boardHost) this.boardHost.replaceChildren();
    this.boardHost = null;
    this.swipeStart = null;
  }

  private paint(): void {
    this.grid?.resize();
  }

  private playing(): boolean {
    return this.phase === "play" && this.state != null && !this.state.over && !this.dialog;
  }

  private tryMove(dir: Dir): void {
    if (!this.playing() || !this.state) return;
    const result = move(this.state, dir);
    if (!result.moved) return;
    const wasWon = this.state.won;
    this.state = result.state;
    this.merged = new Set(result.merged);
    this.spawnIndex = result.spawnIndex;
    this.scores = liveBestFromScore(this.scores, this.state.score, this.state.board, Date.now());
    if (this.state.won && !wasWon && !this.wonDialogShown) {
      this.wonDialogShown = true;
      const ch = dict(this.ctx.locale);
      this.dialog = {
        id: "win",
        title: ch.winModalTitle,
        body: ch.winMessage(this.state.score),
        ok: ch.playAgain,
        cancel: ch.continuePlay,
        actionId: "play-again",
      };
    }
    this.persist();
    this.emit();
  }

  private maybeRecordOver(): void {
    if (!this.state || this.recordedOver || !this.state.over) return;
    this.recordedOver = true;
    const at = Date.now();
    const durationMs =
      this.startedAt != null && at >= this.startedAt ? at - this.startedAt : undefined;
    const { scores, isNewBest } = recordRun({
      score: this.state.score,
      maxTile: maxTile(this.state.board),
      at,
      ...(durationMs != null ? { durationMs } : {}),
      ...(this.state.won ? { won: true } : {}),
    });
    this.scores = scores;
    const ch = dict(this.ctx.locale);
    this.dialog = {
      id: "over",
      title: ch.overModalTitle,
      body: `${ch.overMessage(this.state.score)}${isNewBest ? ` · ${ch.newBestBadge}` : ""}`,
      ok: ch.playAgain,
      cancel: ch.confirmCancel,
      actionId: "play-again",
    };
  }

  private startLocal(): void {
    this.state = newGame();
    this.merged = new Set();
    this.spawnIndex = null;
    this.dialog = undefined;
    this.wonDialogShown = false;
    this.recordedOver = false;
    this.startedAt = Date.now();
    this.matchEpoch += 1;
    this.phase = "play";
    this.persist();
    this.emit();
  }

  private goMenu(clearProgress: boolean): void {
    this.phase = "menu";
    this.state = null;
    this.merged = new Set();
    this.spawnIndex = null;
    this.dialog = undefined;
    this.wonDialogShown = false;
    this.recordedOver = false;
    this.startedAt = null;
    this.scores = loadScores();
    if (clearProgress) clearLocalProgress(SLUG);
    this.emit();
  }

  private hydrate(): void {
    const data = loadLocalProgress<Persist>(SLUG);
    if (!data || data.screen !== "playing") return;
    const state = parseState(data.state);
    if (!state) return;
    this.state = state;
    this.wonDialogShown = data.wonDialogShown === true || state.won;
    this.recordedOver = state.over;
    this.startedAt = typeof data.startedAt === "number" ? data.startedAt : null;
    this.phase = "play";
    const ch = dict(this.ctx.locale);
    if (state.over) {
      this.dialog = {
        id: "over",
        title: ch.overModalTitle,
        body: ch.overMessage(state.score),
        ok: ch.playAgain,
        cancel: ch.confirmCancel,
        actionId: "play-again",
      };
    }
  }

  private persist(): void {
    if (this.phase !== "play" || !this.state) return;
    saveLocalProgress<Persist>(SLUG, {
      screen: "playing",
      state: this.state,
      wonDialogShown: this.wonDialogShown,
      startedAt: this.startedAt,
    });
  }
}

export const playModule: GamePlayModule = {
  createSession: (ctx) => new Game2048Session(ctx),
};
