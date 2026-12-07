/** Pure grid layout / paint helpers. createGridBoard uses these via GridCore. */

export const MIN_CELL_PX = 48;
export const TAP_SLOP = 12;
export const GRID_PADDING = 2;

export function boardSizeOf(size: number): number {
  return Math.max(1, size);
}

export function extraClasses(raw: string | undefined): string {
  if (!raw) return "";
  return raw.split(/\s+/).filter(Boolean).join(" ");
}

export function cellClassName(
  row: number,
  col: number,
  hover: { row: number; col: number } | null,
  paintClass: string | undefined,
  hoverValid: boolean | null,
): string {
  const hovering = Boolean(hover && hover.row === row && hover.col === col);
  return [
    "grid-cell",
    (row + col) % 2 === 1 ? "is-dark" : "is-light",
    hovering ? (hoverValid ? "is-hover-valid" : "is-hover-invalid") : "",
    extraClasses(paintClass),
  ]
    .filter(Boolean)
    .join(" ");
}

export function clampAxis(offset: number, scaled: number, span: number): number {
  if (scaled <= span + 0.5) return (span - scaled) / 2;
  const min = span - scaled;
  return Math.min(0, Math.max(min, offset));
}

export function scaleForCell(px: number, boardPx: number, n: number): number {
  if (boardPx <= 0) return 1;
  return (px * n) / boardPx;
}

export function maxViewScale(scaleForMin: number): number {
  return Math.min(8, Math.max(3, scaleForMin));
}

export function defaultViewScale(
  panEnabled: boolean,
  maxScale: number,
  scaleForMin: number,
): number {
  if (!panEnabled) return 1;
  return Math.min(maxScale, Math.max(1, scaleForMin));
}

export function markStrokeScale(panEnabled: boolean, cellSize: number): number {
  if (!panEnabled) return 1;
  return Math.max(cellSize, 1) / MIN_CELL_PX;
}

export function pixelToCellFromRect(
  px: number,
  py: number,
  n: number,
  rect: { left: number; top: number; width: number; height: number },
): { row: number; col: number } | null {
  if (rect.width < 1 || rect.height < 1) return null;
  const col = Math.floor((px - rect.left) / (rect.width / n));
  const row = Math.floor((py - rect.top) / (rect.height / n));
  if (row < 0 || row >= n || col < 0 || col >= n) return null;
  return { row, col };
}

export function isMobileUA(ua: string, maxTouchPoints: number): boolean {
  if (/Mobi|Android|iPhone|iPod|Windows Phone|webOS|BlackBerry/i.test(ua)) return true;
  if (/iPad/i.test(ua)) return true;
  if (maxTouchPoints > 1 && /Macintosh/.test(ua)) return true;
  return false;
}

export function touchDist(
  a: { clientX: number; clientY: number },
  b: { clientX: number; clientY: number },
): number {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

export function touchMid(
  a: { clientX: number; clientY: number },
  b: { clientX: number; clientY: number },
): { x: number; y: number } {
  return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
}

export function revealPanDelta(opts: {
  rectW: number;
  rectH: number;
  scaled: number;
  cellSize: number;
  viewScale: number;
  viewTx: number;
  viewTy: number;
  row: number;
  col: number;
}): { dx: number; dy: number } | null {
  if (opts.scaled <= opts.rectW + 0.5 && opts.scaled <= opts.rectH + 0.5) return null;
  const span = opts.cellSize * opts.viewScale;
  const inset = Math.max(
    8,
    Math.min(span * 0.35, 28, opts.rectW * 0.1, opts.rectH * 0.1),
  );
  const x0 = opts.col * opts.cellSize * opts.viewScale + opts.viewTx;
  const y0 = opts.row * opts.cellSize * opts.viewScale + opts.viewTy;
  let dx = 0;
  let dy = 0;
  if (span + inset * 2 >= opts.rectW) {
    dx = (opts.rectW - span) / 2 - x0;
  } else if (x0 < inset) {
    dx = inset - x0;
  } else if (x0 + span > opts.rectW - inset) {
    dx = opts.rectW - inset - (x0 + span);
  }
  if (span + inset * 2 >= opts.rectH) {
    dy = (opts.rectH - span) / 2 - y0;
  } else if (y0 < inset) {
    dy = inset - y0;
  } else if (y0 + span > opts.rectH - inset) {
    dy = opts.rectH - inset - (y0 + span);
  }
  return { dx, dy };
}

export function zoomTranslate(opts: {
  localX: number;
  localY: number;
  px: number;
  py: number;
  nextScale: number;
  minScale: number;
  maxScale: number;
}): { scale: number; tx: number; ty: number } {
  const scale = Math.min(opts.maxScale, Math.max(opts.minScale, opts.nextScale));
  return {
    scale,
    tx: opts.px - opts.localX * scale,
    ty: opts.py - opts.localY * scale,
  };
}

export function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}
