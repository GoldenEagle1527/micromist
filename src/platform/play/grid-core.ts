import { GRID_PADDING, MIN_CELL_PX, TAP_SLOP, boardSizeOf, isMobileUA } from "./grid-math";
import shadowCss from "./grid-board-shadow.css?raw";

export type GridCellPaint = {
  className?: string;
};

export type GridBoardSource = {
  size: number;
  /** Injected into the board shadow tree. Selectors see `.grid-cell`. */
  css?: string;
  paintCell: (row: number, col: number) => GridCellPaint;
  isHoverValid?: (row: number, col: number) => boolean;
};

export type GridBoard = {
  resize: () => void;
  render: () => void;
  pixelToCell: (px: number, py: number) => { row: number; col: number } | null;
  setHoverCell: (row: number | null, col: number | null) => void;
  clearHover: () => void;
  revealCell: (row: number, col: number) => void;
  destroy: () => void;
  readonly surface: HTMLElement;
  readonly cellSize: number;
  readonly hover: { row: number; col: number } | null;
  /** Mobile UA: starts zoomed to a usable cell size; pinch and pan to see the rest. */
  readonly panEnabled: boolean;
};

/** Mutable board bag. createGridBoard holds one; modules take it instead of a closure. */
export type GridCore = {
  source: GridBoardSource;
  viewport: HTMLElement;
  surface: HTMLElement;
  cells: HTMLElement;
  host: HTMLElement | null;
  panEnabled: boolean;
  cellSize: number;
  boardPx: number;
  padding: number;
  hoverCell: { row: number; col: number } | null;
  cachedIsDark: boolean | null;
  destroyed: boolean;
  viewScale: number;
  viewTx: number;
  viewTy: number;
  minCellPx: number;
  ignoreClickUntil: number;
  dragging: boolean;
  pinchStartDist: number;
  pinchStartScale: number;
  lastTouchX: number;
  lastTouchY: number;
  gestureMoved: boolean;
  tapSlop: number;
  lastFitKey: string;
  panAnimId: number;
  slots: HTMLElement[];
};

export function boardSize(g: GridCore): number {
  return boardSizeOf(g.source.size);
}

export function detectPanEnabled(): boolean {
  if (typeof navigator === "undefined") return false;
  return isMobileUA(navigator.userAgent, navigator.maxTouchPoints ?? 0);
}

export function createGridCore(mount: HTMLElement, source: GridBoardSource): GridCore {
  const viewport = document.createElement("div");
  viewport.className = "grid-board-viewport";
  const surface = document.createElement("div");
  surface.className = "grid-board";
  viewport.append(surface);
  mount.append(viewport);

  const shadow = surface.attachShadow({ mode: "open" });
  const platformStyle = document.createElement("style");
  platformStyle.textContent = shadowCss;
  const gameStyle = document.createElement("style");
  gameStyle.textContent = source.css ?? "";
  const cells = document.createElement("div");
  cells.className = "grid-board-cells";
  shadow.append(platformStyle, gameStyle, cells);

  const host = viewport.parentElement;
  const panEnabled = detectPanEnabled();
  if (panEnabled) {
    viewport.classList.add("is-pan");
    host?.classList.add("is-pan");
  }

  return {
    source,
    viewport,
    surface,
    cells,
    host,
    panEnabled,
    cellSize: 32,
    boardPx: 0,
    padding: GRID_PADDING,
    hoverCell: null,
    cachedIsDark: null,
    destroyed: false,
    viewScale: 1,
    viewTx: 0,
    viewTy: 0,
    minCellPx: MIN_CELL_PX,
    ignoreClickUntil: 0,
    dragging: false,
    pinchStartDist: 0,
    pinchStartScale: 1,
    lastTouchX: 0,
    lastTouchY: 0,
    gestureMoved: false,
    tapSlop: TAP_SLOP,
    lastFitKey: "",
    panAnimId: 0,
    slots: [],
  };
}
