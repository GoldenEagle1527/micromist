import { boardSize, type GridCore } from "./grid-core";
import { cellClassName, pixelToCellFromRect } from "./grid-math";

export function rebuildCells(g: GridCore, n: number): void {
  g.cells.replaceChildren();
  g.slots = [];
  for (let i = 0; i < n * n; i++) {
    const root = document.createElement("div");
    const hover = document.createElement("div");
    hover.className = "grid-cell-hover";
    root.append(hover);
    g.cells.append(root);
    g.slots.push(root);
  }
}

export function renderGrid(g: GridCore): void {
  if (g.destroyed) return;
  const n = boardSize(g);
  if (g.slots.length !== n * n) rebuildCells(g, n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const slot = g.slots[r * n + c];
      if (!slot) continue;
      const paint = g.source.paintCell(r, c);
      const hovering = Boolean(g.hoverCell && g.hoverCell.row === r && g.hoverCell.col === c);
      const valid = hovering ? (g.source.isHoverValid ? g.source.isHoverValid(r, c) : true) : null;
      slot.className = cellClassName(r, c, g.hoverCell, paint.className, valid);
    }
  }
}

export function pixelToCell(g: GridCore, px: number, py: number): { row: number; col: number } | null {
  return pixelToCellFromRect(px, py, boardSize(g), g.surface.getBoundingClientRect());
}

export function setHoverCell(g: GridCore, row: number | null, col: number | null): void {
  if (row === null || col === null) {
    if (g.hoverCell) {
      g.hoverCell = null;
      renderGrid(g);
    }
    return;
  }
  if (g.hoverCell && g.hoverCell.row === row && g.hoverCell.col === col) return;
  g.hoverCell = { row, col };
  renderGrid(g);
}

export function clearHover(g: GridCore): void {
  if (g.hoverCell) {
    g.hoverCell = null;
    renderGrid(g);
  }
}
