import type { BoardHandle } from "../../platform/play";
import { createGridBoard, type GridCellPaint } from "../../platform/play/grid-board";
import boardCss from "./board-cells.css?raw";
import { SIZE, keyToDir, tileClass, type Dir } from "./engine";
import { playing, tryMove } from "./play-match";
import type { Game2048PlayState } from "./play-state";

const SWIPE_MIN = 36;

function typingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || target.isContentEditable;
}

export function paintCell(s: Game2048PlayState, row: number, col: number): GridCellPaint {
  const state = s.state;
  if (!state) return {};
  const index = row * SIZE + col;
  const value = state.board[index] ?? 0;
  if (value <= 0) return {};
  const classes = [tileClass(value)];
  if (s.spawnIndex === index) classes.push("spawn");
  if (s.merged.has(index)) classes.push("merged");
  return { className: classes.join(" ") };
}

export function paint(s: Game2048PlayState): void {
  s.grid?.resize();
}

export function bindBoard(s: Game2048PlayState, host: HTMLElement): BoardHandle {
  destroyGrid(s);
  s.boardHost = host;
  host.replaceChildren();
  s.grid = createGridBoard(host, {
    css: boardCss,
    get size() {
      return SIZE;
    },
    paintCell: (row, col) => paintCell(s, row, col),
    isHoverValid: () => false,
  });
  hookBoard(s);
  paint(s);
  return {
    destroy: () => {
      if (s.boardHost === host) destroyGrid(s);
    },
  };
}

function hookBoard(s: Game2048PlayState): void {
  const grid = s.grid;
  if (!grid) return;
  const listeners = {
    onKey: (event: KeyboardEvent): void => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (typingTarget(event.target)) return;
      if (!playing(s)) return;
      const dir = keyToDir(event.key);
      if (!dir) return;
      event.preventDefault();
      tryMove(s, dir);
    },
    onTouchStart: (event: TouchEvent): void => {
      if (event.touches.length !== 1) {
        s.swipeStart = null;
        return;
      }
      const touch = event.touches[0];
      if (!touch) return;
      s.swipeStart = { x: touch.clientX, y: touch.clientY };
    },
    onTouchMove: (event: TouchEvent): void => {
      const start = s.swipeStart;
      if (!start || event.touches.length !== 1) return;
      const touch = event.touches[0];
      if (!touch) return;
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (Math.hypot(dx, dy) > 12) event.preventDefault();
    },
    onTouchEnd: (event: TouchEvent): void => {
      const start = s.swipeStart;
      s.swipeStart = null;
      if (!start) return;
      const touch = event.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_MIN) return;
      const dir: Dir =
        Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
      tryMove(s, dir);
    },
    onTouchCancel: (): void => {
      s.swipeStart = null;
    },
  };
  s.boardListeners = listeners;
  const surface = grid.surface;
  surface.addEventListener("touchstart", listeners.onTouchStart, { passive: true });
  surface.addEventListener("touchmove", listeners.onTouchMove, { passive: false });
  surface.addEventListener("touchend", listeners.onTouchEnd);
  surface.addEventListener("touchcancel", listeners.onTouchCancel);
  window.addEventListener("keydown", listeners.onKey);
}

function unhookBoard(s: Game2048PlayState): void {
  const grid = s.grid;
  const listeners = s.boardListeners;
  if (grid && listeners) {
    const surface = grid.surface;
    surface.removeEventListener("touchstart", listeners.onTouchStart);
    surface.removeEventListener("touchmove", listeners.onTouchMove);
    surface.removeEventListener("touchend", listeners.onTouchEnd);
    surface.removeEventListener("touchcancel", listeners.onTouchCancel);
  }
  if (listeners) window.removeEventListener("keydown", listeners.onKey);
  s.boardListeners = null;
}

export function destroyGrid(s: Game2048PlayState): void {
  unhookBoard(s);
  s.grid?.destroy();
  s.grid = null;
  if (s.boardHost) s.boardHost.replaceChildren();
  s.boardHost = null;
  s.swipeStart = null;
}
