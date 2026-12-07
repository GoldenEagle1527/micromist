import { boardSize, type GridCore } from "./grid-core";
import {
  clampAxis,
  defaultViewScale,
  easeOutCubic,
  markStrokeScale,
  maxViewScale,
  revealPanDelta,
  scaleForCell,
} from "./grid-math";
import { renderGrid } from "./grid-paint";
import { applyThemeVars, DARK_COLORS, detectDarkTheme, LIGHT_COLORS } from "./grid-theme";

export function isDark(g: GridCore): boolean {
  if (g.cachedIsDark === null) {
    g.cachedIsDark = detectDarkTheme();
  }
  return g.cachedIsDark;
}

export function applyTheme(g: GridCore): void {
  applyThemeVars(g.surface, isDark(g) ? DARK_COLORS : LIGHT_COLORS);
}

export function scaleForMinCell(g: GridCore): number {
  return scaleForCell(g.minCellPx, g.boardPx, boardSize(g));
}

export function viewMaxScale(g: GridCore): number {
  return maxViewScale(scaleForMinCell(g));
}

export function viewDefaultScale(g: GridCore): number {
  return defaultViewScale(g.panEnabled, viewMaxScale(g), scaleForMinCell(g));
}

export function applyLayoutVars(g: GridCore): void {
  g.surface.style.setProperty("--grid-n", String(boardSize(g)));
  g.surface.style.setProperty("--grid-cell-size", `${g.cellSize}px`);
  g.surface.style.setProperty("--grid-mark-scale", String(markStrokeScale(g.panEnabled, g.cellSize)));
}

export function centerView(g: GridCore): void {
  const rect = g.viewport.getBoundingClientRect();
  const scaled = g.boardPx * g.viewScale;
  g.viewTx = (rect.width - scaled) / 2;
  g.viewTy = (rect.height - scaled) / 2;
}

export function clampView(g: GridCore): void {
  const rect = g.viewport.getBoundingClientRect();
  const scaled = g.boardPx * g.viewScale;
  g.viewTx = clampAxis(g.viewTx, scaled, rect.width);
  g.viewTy = clampAxis(g.viewTy, scaled, rect.height);
}

export function applyView(g: GridCore): void {
  if (!g.panEnabled) {
    g.surface.style.transform = "";
    return;
  }
  g.surface.style.transformOrigin = "0 0";
  g.surface.style.transform = `translate(${g.viewTx}px, ${g.viewTy}px) scale(${g.viewScale})`;
}

export function cancelPanAnim(g: GridCore): void {
  if (!g.panAnimId) return;
  cancelAnimationFrame(g.panAnimId);
  g.panAnimId = 0;
}

export function animatePan(g: GridCore, toTx: number, toTy: number): void {
  cancelPanAnim(g);
  const fromTx = g.viewTx;
  const fromTy = g.viewTy;
  const dist = Math.hypot(toTx - fromTx, toTy - fromTy);
  if (dist < 0.5) return;
  const duration = Math.min(420, Math.max(240, dist * 0.55));
  const started = performance.now();
  function tick(now: number): void {
    if (g.destroyed) {
      g.panAnimId = 0;
      return;
    }
    const t = Math.min(1, (now - started) / duration);
    const e = easeOutCubic(t);
    g.viewTx = fromTx + (toTx - fromTx) * e;
    g.viewTy = fromTy + (toTy - fromTy) * e;
    applyView(g);
    if (t < 1) {
      g.panAnimId = requestAnimationFrame(tick);
      return;
    }
    g.panAnimId = 0;
  }
  g.panAnimId = requestAnimationFrame(tick);
}

export function revealCell(g: GridCore, row: number, col: number): void {
  if (!g.panEnabled || g.destroyed || g.viewScale <= 1.001) return;
  if (g.pinchStartDist > 0 || (g.dragging && g.gestureMoved)) return;
  const rect = g.viewport.getBoundingClientRect();
  const scaled = g.boardPx * g.viewScale;
  const delta = revealPanDelta({
    rectW: rect.width,
    rectH: rect.height,
    scaled,
    cellSize: g.cellSize,
    viewScale: g.viewScale,
    viewTx: g.viewTx,
    viewTy: g.viewTy,
    row,
    col,
  });
  if (!delta) return;
  const toTx = clampAxis(g.viewTx + delta.dx, scaled, rect.width);
  const toTy = clampAxis(g.viewTy + delta.dy, scaled, rect.height);
  animatePan(g, toTx, toTy);
}

export function zoomAt(g: GridCore, clientX: number, clientY: number, nextScale: number): void {
  const rect = g.viewport.getBoundingClientRect();
  const px = clientX - rect.left;
  const py = clientY - rect.top;
  const clamped = Math.min(viewMaxScale(g), Math.max(1, nextScale));
  const localX = (px - g.viewTx) / g.viewScale;
  const localY = (py - g.viewTy) / g.viewScale;
  g.viewScale = clamped;
  g.viewTx = px - localX * g.viewScale;
  g.viewTy = py - localY * g.viewScale;
  clampView(g);
  applyView(g);
}

export function resizeGrid(g: GridCore): void {
  if (g.destroyed) return;
  g.cachedIsDark = detectDarkTheme();
  applyTheme(g);
  const wrapperRect = g.viewport.getBoundingClientRect();
  const availableWidth = wrapperRect.width - g.padding * 2;
  const availableHeight = wrapperRect.height - g.padding * 2;
  if (availableWidth < 2 || availableHeight < 2) return;
  const available = Math.min(availableWidth, availableHeight);
  const n = boardSize(g);
  const fitKey = `${n}:${Math.round(available)}`;
  if (fitKey === g.lastFitKey && g.boardPx > 0) {
    applyLayoutVars(g);
    renderGrid(g);
    return;
  }
  const firstFit = g.lastFitKey === "";
  const nChanged = g.lastFitKey !== "" && !g.lastFitKey.startsWith(`${n}:`);
  g.lastFitKey = fitKey;
  g.cellSize = Math.max(Math.floor(available / n), 1);
  g.boardPx = g.cellSize * n;
  g.surface.style.width = `${g.boardPx}px`;
  g.surface.style.height = `${g.boardPx}px`;
  applyLayoutVars(g);

  if (g.panEnabled && (firstFit || nChanged)) {
    cancelPanAnim(g);
    g.viewScale = viewDefaultScale(g);
    centerView(g);
  }
  clampView(g);
  applyView(g);
  renderGrid(g);
}
