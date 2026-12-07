import type { GridCore } from "./grid-core";
import { touchDist, touchMid } from "./grid-math";
import { detectDarkTheme } from "./grid-theme";
import { applyTheme, applyView, cancelPanAnim, clampView, resizeGrid, zoomAt } from "./grid-view";

function onTouchStart(g: GridCore, event: TouchEvent): void {
  if (!g.panEnabled || g.destroyed) return;
  cancelPanAnim(g);
  g.gestureMoved = false;
  if (event.touches.length >= 2) {
    g.pinchStartDist = touchDist(event.touches[0]!, event.touches[1]!);
    g.pinchStartScale = g.viewScale;
    g.dragging = false;
    event.preventDefault();
    return;
  }
  if (event.touches.length === 1) {
    g.pinchStartDist = 0;
    g.dragging = true;
    g.lastTouchX = event.touches[0]!.clientX;
    g.lastTouchY = event.touches[0]!.clientY;
  }
}

function onTouchMove(g: GridCore, event: TouchEvent): void {
  if (!g.panEnabled || g.destroyed) return;
  if (event.touches.length >= 2) {
    event.preventDefault();
    g.gestureMoved = true;
    g.ignoreClickUntil = performance.now() + 400;
    const a = event.touches[0]!;
    const b = event.touches[1]!;
    if (g.pinchStartDist > 0) {
      const mid = touchMid(a, b);
      zoomAt(g, mid.x, mid.y, g.pinchStartScale * (touchDist(a, b) / g.pinchStartDist));
    }
    g.dragging = false;
    return;
  }
  if (!g.dragging || event.touches.length !== 1) return;
  const x = event.touches[0]!.clientX;
  const y = event.touches[0]!.clientY;
  const dx = x - g.lastTouchX;
  const dy = y - g.lastTouchY;
  if (g.viewScale <= 1.001) return;
  if (!g.gestureMoved && Math.hypot(dx, dy) < g.tapSlop) return;
  event.preventDefault();
  g.gestureMoved = true;
  g.ignoreClickUntil = performance.now() + 400;
  g.lastTouchX = x;
  g.lastTouchY = y;
  g.viewTx += dx;
  g.viewTy += dy;
  clampView(g);
  applyView(g);
}

function onTouchEnd(g: GridCore, event: TouchEvent): void {
  if (!g.panEnabled || g.destroyed) return;
  if (event.touches.length >= 2) {
    g.pinchStartDist = touchDist(event.touches[0]!, event.touches[1]!);
    g.pinchStartScale = g.viewScale;
    g.dragging = false;
    return;
  }
  if (event.touches.length === 1) {
    g.pinchStartDist = 0;
    g.dragging = true;
    g.lastTouchX = event.touches[0]!.clientX;
    g.lastTouchY = event.touches[0]!.clientY;
    return;
  }
  g.dragging = false;
  g.pinchStartDist = 0;
  applyView(g);
}

function onClickCapture(g: GridCore, event: Event): void {
  if (performance.now() >= g.ignoreClickUntil) return;
  event.stopImmediatePropagation();
  event.preventDefault();
}

export function bindGridGestures(g: GridCore): () => void {
  const start = (event: TouchEvent) => onTouchStart(g, event);
  const move = (event: TouchEvent) => onTouchMove(g, event);
  const end = (event: TouchEvent) => onTouchEnd(g, event);
  const click = (event: Event) => onClickCapture(g, event);
  const touchOpts: AddEventListenerOptions = { passive: false };
  g.viewport.addEventListener("touchstart", start, touchOpts);
  g.viewport.addEventListener("touchmove", move, touchOpts);
  g.viewport.addEventListener("touchend", end);
  g.viewport.addEventListener("touchcancel", end);
  g.surface.addEventListener("click", click, true);
  return () => {
    g.viewport.removeEventListener("touchstart", start);
    g.viewport.removeEventListener("touchmove", move);
    g.viewport.removeEventListener("touchend", end);
    g.viewport.removeEventListener("touchcancel", end);
    g.surface.removeEventListener("click", click, true);
  };
}

export function bindGridObservers(g: GridCore): () => void {
  const onWindowResize = () => resizeGrid(g);
  window.addEventListener("resize", onWindowResize);
  const visualViewport = window.visualViewport;
  visualViewport?.addEventListener("resize", onWindowResize);
  const themeObserver = new MutationObserver(() => {
    g.cachedIsDark = detectDarkTheme();
    applyTheme(g);
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  const ro = new ResizeObserver(() => resizeGrid(g));
  ro.observe(g.viewport);
  return () => {
    window.removeEventListener("resize", onWindowResize);
    visualViewport?.removeEventListener("resize", onWindowResize);
    themeObserver.disconnect();
    ro.disconnect();
  };
}
