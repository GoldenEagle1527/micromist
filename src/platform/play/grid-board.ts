/**
 * The one play board: a square CSS grid.
 * Platform owns chrome (checkerboard, lines, hover, pan).
 * Games inject CSS for `.grid-cell` and set `className` per cell.
 *
 * Custom properties on the board host (light/dark):
 * --grid-bg --grid-line --grid-cell-light --grid-cell-dark
 * --grid-tint-red --grid-tint-blue --grid-emphasis
 * --grid-ring-last --grid-ring-hint
 * --grid-hover-valid --grid-hover-invalid
 * --grid-piece-red --grid-piece-blue --grid-piece-black --grid-piece-white
 * --grid-piece-neutral --grid-piece-shadow --grid-piece-white-edge
 * --grid-n --grid-cell-size --grid-mark-scale
 *
 * Theme / paint / pan / gestures live in grid-*.ts. Do not grow this file.
 */
import { createGridCore, type GridBoard, type GridBoardSource } from "./grid-core";
import { bindGridGestures, bindGridObservers } from "./grid-gestures";
import { clearHover, pixelToCell, renderGrid, setHoverCell } from "./grid-paint";
import { applyTheme, cancelPanAnim, resizeGrid, revealCell } from "./grid-view";

export type { GridBoard, GridBoardSource, GridCellPaint } from "./grid-core";

export function createGridBoard(mount: HTMLElement, source: GridBoardSource): GridBoard {
  const g = createGridCore(mount, source);
  applyTheme(g);
  const stopObservers = bindGridObservers(g);
  const stopGestures = bindGridGestures(g);
  requestAnimationFrame(() => resizeGrid(g));

  return {
    resize: () => resizeGrid(g),
    render: () => renderGrid(g),
    pixelToCell: (px, py) => pixelToCell(g, px, py),
    setHoverCell: (row, col) => setHoverCell(g, row, col),
    clearHover: () => clearHover(g),
    revealCell: (row, col) => revealCell(g, row, col),
    destroy() {
      g.destroyed = true;
      cancelPanAnim(g);
      g.hoverCell = null;
      g.slots = [];
      stopObservers();
      stopGestures();
      g.viewport.classList.remove("is-pan");
      g.host?.classList.remove("is-pan");
      g.viewport.remove();
    },
    surface: g.surface,
    get cellSize() {
      return g.cellSize;
    },
    get hover() {
      return g.hoverCell;
    },
    get panEnabled() {
      return g.panEnabled;
    },
  };
}
