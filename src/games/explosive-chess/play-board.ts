import type { BoardHandle } from "../../platform/play";
import type { GridBoard } from "../../platform/play/grid-board";
import { createBoardRenderer } from "./boardRenderer";
import type { AnimationFrame, GameInstance } from "./engine";
import { dict } from "./play-chrome";
import { afterMove, mountLocalBoard } from "./play-match";
import { tryMountOnlineBoard } from "./play-room";
import { emit, type ExplosivePlayState } from "./play-state";
import { clampExplosionDelay } from "./settings";

export function matchExplosionDelay(s: ExplosivePlayState): number {
  const raw =
    s.settings.opponent === "online"
      ? (s.onlineConfig?.explosionDelayMs ?? s.settings.explosionDelayMs)
      : s.settings.explosionDelayMs;
  return clampExplosionDelay(raw);
}

export async function playFrames(
  s: ExplosivePlayState,
  frames: AnimationFrame[],
  renderer: GridBoard,
): Promise<void> {
  if (frames.length === 0) {
    s.boardMarks.flash = null;
    renderer.render();
    return;
  }
  s.animating = true;
  for (const frame of frames) {
    s.boardMarks.flash = new Set([frame.explodedCell, ...frame.affectedCells]);
    renderer.render();
    const delay = matchExplosionDelay(s);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
  }
  s.boardMarks.flash = null;
  renderer.render();
  s.animating = false;
}

export function destroyBoard(s: ExplosivePlayState): void {
  s.resizeCleanup?.();
  s.resizeCleanup = null;
  s.ai?.destroy();
  s.ai = null;
  s.renderer?.destroy();
  s.renderer = null;
  s.boardMarks.lastMove = null;
  s.boardMarks.flash = null;
  s.game = null;
}

export function markLast(s: ExplosivePlayState, row: number, col: number): void {
  const prev = s.boardMarks.lastMove;
  s.boardMarks.lastMove = { row, col };
  if (prev?.row !== row || prev?.col !== col) s.renderer?.revealCell(row, col);
}

export function clearMoveLock(s: ExplosivePlayState): void {
  if (s.moveTimeout) {
    clearTimeout(s.moveTimeout);
    s.moveTimeout = null;
  }
  s.busy = false;
}

export function armMoveLock(s: ExplosivePlayState): void {
  s.busy = true;
  if (s.moveTimeout) clearTimeout(s.moveTimeout);
  s.moveTimeout = setTimeout(() => {
    s.busy = false;
    const ex = dict(s.ctx.locale);
    s.onlineStatus = ex.moveTimeout;
    s.tip = ex.moveTimeoutTip;
    s.moveTimeout = null;
    emit(s);
  }, 6000);
}

export function hookBoard(s: ExplosivePlayState): void {
  const renderer = s.renderer;
  if (!renderer) return;
  const surface = renderer.surface;
  surface.onclick = (e) => handlePointer(s, e.clientX, e.clientY);
  surface.onmousemove = (e) => {
    const game = s.game;
    if (!s.renderer || !game || game.gameOver) {
      s.renderer?.clearHover();
      return;
    }
    if (s.settings.opponent === "online" && s.myColor != null && game.currentTurn !== s.myColor) {
      s.renderer.clearHover();
      return;
    }
    const cell = s.renderer.pixelToCell(e.clientX, e.clientY);
    if (cell) s.renderer.setHoverCell(cell.row, cell.col);
    else s.renderer.clearHover();
  };
  surface.onmouseleave = () => s.renderer?.clearHover();
  surface.ontouchstart = (e) => {
    if (renderer.panEnabled) return;
    e.preventDefault();
    const touch = e.touches[0];
    if (touch) handlePointer(s, touch.clientX, touch.clientY);
  };
  const onResize = () => s.renderer?.resize();
  window.addEventListener("resize", onResize);
  const themeObserver = new MutationObserver(() => s.renderer?.resize());
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  s.resizeCleanup = () => {
    window.removeEventListener("resize", onResize);
    themeObserver.disconnect();
  };
}

export function attachBoard(s: ExplosivePlayState, game: GameInstance): void {
  if (!s.host || s.renderer) return;
  const renderer = createBoardRenderer(s.host, game, s.boardMarks);
  s.renderer = renderer;
  renderer.resize();
  hookBoard(s);
}

export function bindBoard(s: ExplosivePlayState, host: HTMLElement): BoardHandle {
  s.host = host;
  host.replaceChildren();
  if (s.phase === "play") {
    if (s.settings.opponent === "online") tryMountOnlineBoard(s);
    else mountLocalBoard(s);
  }
  return {
    destroy: () => {
      if (s.host === host) s.host = null;
      destroyBoard(s);
      host.replaceChildren();
    },
  };
}

function handlePointer(s: ExplosivePlayState, clientX: number, clientY: number): void {
  const game = s.game;
  const renderer = s.renderer;
  const mode = s.settings.opponent;
  if (!game || !renderer || game.gameOver || s.busy || s.animating) return;
  if (mode === "ai" && game.currentTurn === s.aiColor) return;
  if (mode === "online") {
    const mine = s.myColor;
    if (mine == null || game.currentTurn !== mine) return;
    if (!s.client?.isOpen) {
      s.onlineStatus = dict(s.ctx.locale).notConnected;
      emit(s);
      return;
    }
    const cell = renderer.pixelToCell(clientX, clientY);
    if (!cell || !game.isValidMove(cell.row, cell.col, mine) || s.busy) return;
    armMoveLock(s);
    const sent = s.client.move(cell.row, cell.col);
    if (!sent) {
      clearMoveLock(s);
      s.onlineStatus = dict(s.ctx.locale).sendFail;
    }
    emit(s);
    return;
  }
  const cell = renderer.pixelToCell(clientX, clientY);
  if (!cell || !game.isValidMove(cell.row, cell.col, game.currentTurn)) return;
  const result = game.makeMove(cell.row, cell.col, game.currentTurn);
  if (!result) return;
  markLast(s, cell.row, cell.col);
  void afterMove(s, result);
}
