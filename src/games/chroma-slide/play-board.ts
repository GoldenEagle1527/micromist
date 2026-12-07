import type { BoardHandle } from "../../platform/play";
import { createGridBoard, type GridCellPaint } from "../../platform/play/grid-board";
import boardCss from "./board-cells.css?raw";
import { EMPTY, TILE_COLORS, isLegalClick, type PuzzleState } from "./engine";
import { clickCell, solving } from "./play-match";
import type { ChromaPlayState } from "./play-state";

function chromaBoardCss(): string {
  const tiles = TILE_COLORS.map((hex, i) => `.grid-cell.tile-${i}{--tile:${hex}}`);
  return `${tiles.join("\n")}\n${boardCss}`;
}

function onSlideLine(puzzle: PuzzleState, hoverIndex: number, index: number): boolean {
  const { size, emptyIndex } = puzzle;
  const er = Math.floor(emptyIndex / size);
  const ec = emptyIndex % size;
  const hr = Math.floor(hoverIndex / size);
  const hc = hoverIndex % size;
  const r = Math.floor(index / size);
  const c = index % size;
  if (er === hr) {
    const lo = Math.min(ec, hc);
    const hi = Math.max(ec, hc);
    return r === er && c >= lo && c <= hi;
  }
  const lo = Math.min(er, hr);
  const hi = Math.max(er, hr);
  return c === ec && r >= lo && r <= hi;
}

function hoverValid(s: ChromaPlayState, row: number, col: number): boolean {
  const puzzle = s.puzzle;
  if (!puzzle || !solving(s)) return false;
  return isLegalClick(puzzle, row * puzzle.size + col);
}

export function paintCell(s: ChromaPlayState, row: number, col: number): GridCellPaint {
  const puzzle = s.puzzle;
  if (!puzzle) return {};
  const index = row * puzzle.size + col;
  const cell = puzzle.board[index] ?? EMPTY;
  const isEmpty = cell === EMPTY || index === puzzle.emptyIndex;
  const hoverIndex = s.roomCode ? null : s.hoverIndex;
  const legalHover = hoverIndex != null && solving(s) && isLegalClick(puzzle, hoverIndex);
  const path = Boolean(legalHover && hoverIndex != null && onSlideLine(puzzle, hoverIndex, index));
  if (isEmpty) return { className: path ? "hint" : "" };
  const classes = ["tile", `tile-${cell}`];
  if (path) classes.push("hint");
  return { className: classes.join(" ") };
}

export function paint(s: ChromaPlayState): void {
  s.grid?.resize();
}

export function bindBoard(s: ChromaPlayState, host: HTMLElement): BoardHandle {
  destroyGrid(s);
  s.boardHost = host;
  host.replaceChildren();
  s.grid = createGridBoard(host, {
    css: chromaBoardCss(),
    get size() {
      return s.puzzle?.size ?? 8;
    },
    paintCell: (row, col) => paintCell(s, row, col),
    isHoverValid: (row, col) => hoverValid(s, row, col),
  });
  hookBoard(s);
  paint(s);
  return {
    destroy: () => {
      if (s.boardHost === host) destroyGrid(s);
    },
  };
}

function hookBoard(s: ChromaPlayState): void {
  const grid = s.grid;
  if (!grid) return;
  const surface = grid.surface;
  surface.onclick = (event) => {
    const cell = grid.pixelToCell(event.clientX, event.clientY);
    if (!cell || !s.puzzle) return;
    clickCell(s, cell.row * s.puzzle.size + cell.col);
  };
  surface.onmousemove = (event) => {
    if (s.roomCode || !solving(s)) {
      s.hoverIndex = null;
      grid.clearHover();
      return;
    }
    const cell = grid.pixelToCell(event.clientX, event.clientY);
    if (!cell || !s.puzzle) {
      s.hoverIndex = null;
      grid.clearHover();
      return;
    }
    s.hoverIndex = cell.row * s.puzzle.size + cell.col;
    grid.setHoverCell(cell.row, cell.col);
  };
  surface.onmouseleave = () => {
    s.hoverIndex = null;
    grid.clearHover();
  };
  surface.ontouchstart = (event) => {
    if (grid.panEnabled) return;
    event.preventDefault();
    const touch = event.touches[0];
    if (!touch || !s.puzzle) return;
    const cell = grid.pixelToCell(touch.clientX, touch.clientY);
    if (cell) clickCell(s, cell.row * s.puzzle.size + cell.col);
  };
}

export function destroyGrid(s: ChromaPlayState): void {
  s.grid?.destroy();
  s.grid = null;
  if (s.boardHost) s.boardHost.replaceChildren();
  s.boardHost = null;
}
