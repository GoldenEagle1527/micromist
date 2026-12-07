import type { BoardHandle } from "../../platform/play";
import { createGridBoard, type GridCellPaint } from "../../platform/play/grid-board";
import boardCss from "./board-cells.css?raw";
import { SIZE, canActOn } from "./engine";
import { boardState, canPlayIndex, onPointClick, paint } from "./play-match";
import type { GomokuPlayState } from "./play-state";

export function paintCell(s: GomokuPlayState, row: number, col: number): GridCellPaint {
  const state = boardState(s);
  if (!state) return {};
  const index = row * state.size + col;
  const stone = state.board[index];
  const pending = state.pending;
  const selected = pending?.kind === "remove" && pending.selected.includes(index);
  const choosing = pending?.kind === "remove";
  const marked = choosing ? canActOn(state, index) : (state.winLine?.includes(index) ?? false);
  const flipping = s.flipHint === index;
  const last = state.lastMove;
  const isLast = last != null && last === index && Boolean(state.board[last]) && !marked && !flipping;
  const classes: string[] = [];
  if (marked || flipping) classes.push("hint");
  else if (isLast) classes.push("last");
  if (selected || flipping) classes.push(state.turn === 1 ? "seat-red" : "seat-blue");
  if (stone === 1) classes.push("disc-black");
  if (stone === 2) classes.push("disc-white");
  return { className: classes.join(" ") };
}

export function bindBoard(s: GomokuPlayState, host: HTMLElement): BoardHandle {
  destroyGrid(s);
  s.boardHost = host;
  host.replaceChildren();
  s.grid = createGridBoard(host, {
    css: boardCss,
    get size() {
      return boardState(s)?.size ?? SIZE;
    },
    paintCell: (row, col) => paintCell(s, row, col),
    isHoverValid: (row, col) => canPlayIndex(s, row * (boardState(s)?.size ?? SIZE) + col),
  });
  hookBoard(s);
  paint(s);
  return {
    destroy: () => {
      if (s.boardHost === host) destroyGrid(s);
    },
  };
}

function hookBoard(s: GomokuPlayState): void {
  const grid = s.grid;
  if (!grid) return;
  const surface = grid.surface;
  surface.onclick = (event) => {
    const cell = grid.pixelToCell(event.clientX, event.clientY);
    const state = boardState(s);
    if (!cell || !state) return;
    onPointClick(s, cell.row * state.size + cell.col);
  };
  surface.onmousemove = (event) => {
    const cell = grid.pixelToCell(event.clientX, event.clientY);
    if (cell) grid.setHoverCell(cell.row, cell.col);
    else grid.clearHover();
  };
  surface.onmouseleave = () => grid.clearHover();
  surface.ontouchstart = (event) => {
    if (grid.panEnabled) return;
    event.preventDefault();
    const touch = event.touches[0];
    const state = boardState(s);
    if (!touch || !state) return;
    const cell = grid.pixelToCell(touch.clientX, touch.clientY);
    if (cell) onPointClick(s, cell.row * state.size + cell.col);
  };
}

export function destroyGrid(s: GomokuPlayState): void {
  s.grid?.destroy();
  s.grid = null;
  s.revealedMove = null;
  if (s.boardHost) s.boardHost.replaceChildren();
  s.boardHost = null;
}
