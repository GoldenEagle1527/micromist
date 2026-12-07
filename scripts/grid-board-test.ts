/**
 * Characterization tests for grid-board math (paint class, pan, pixel→cell).
 * Run: npm run test:grid-board
 */
import { createChecker } from "./lib/checks";
import {
  boardSizeOf,
  cellClassName,
  clampAxis,
  defaultViewScale,
  extraClasses,
  isMobileUA,
  markStrokeScale,
  maxViewScale,
  MIN_CELL_PX,
  pixelToCellFromRect,
  revealPanDelta,
  scaleForCell,
  TAP_SLOP,
  touchDist,
  touchMid,
  zoomTranslate,
} from "../src/platform/play/grid-math";

const c = createChecker();

c.section("boardSize / classes");
c.check(boardSizeOf(0) === 1 && boardSizeOf(-3) === 1, "size floors at 1");
c.check(boardSizeOf(15) === 15, "positive size");
c.check(extraClasses(undefined) === "" && extraClasses("  a  b  ") === "a b", "class tokens");
{
  const idle = cellClassName(0, 0, null, "disc-black last", null);
  c.check(idle === "grid-cell is-light disc-black last", "even cell light + paint");
  const dark = cellClassName(0, 1, null, undefined, null);
  c.check(dark === "grid-cell is-dark", "odd cell dark");
  const hover = cellClassName(2, 3, { row: 2, col: 3 }, "tile", true);
  c.check(hover.includes("is-hover-valid") && hover.includes("tile"), "valid hover");
  const bad = cellClassName(2, 3, { row: 2, col: 3 }, "", false);
  c.check(bad.includes("is-hover-invalid") && !bad.includes("is-hover-valid"), "invalid hover");
  const other = cellClassName(2, 3, { row: 0, col: 0 }, "x", true);
  c.check(!other.includes("is-hover"), "hover only on the hovered cell");
}

c.section("pixelToCellFromRect");
{
  const rect = { left: 10, top: 20, width: 100, height: 100 };
  c.check(
    JSON.stringify(pixelToCellFromRect(10, 20, 10, rect)) === JSON.stringify({ row: 0, col: 0 }),
    "top-left cell",
  );
  c.check(
    JSON.stringify(pixelToCellFromRect(59, 69, 10, rect)) === JSON.stringify({ row: 4, col: 4 }),
    "mid cell",
  );
  c.check(pixelToCellFromRect(9, 20, 10, rect) === null, "left of board");
  c.check(pixelToCellFromRect(10, 20, 10, { ...rect, width: 0 }) === null, "zero width");
}

c.section("pan / scale");
c.check(clampAxis(0, 50, 100) === 25, "undersized board is centered");
c.check(clampAxis(-10, 200, 100) === -10, "in-range pan kept");
c.check(clampAxis(5, 200, 100) === 0, "positive pan clamps to 0");
c.check(clampAxis(-200, 200, 100) === -100, "too far left clamps to min");
c.check(scaleForCell(48, 0, 15) === 1, "no board px → 1");
c.check(scaleForCell(48, 240, 8) === (48 * 8) / 240, "scale = targetCell * n / board");
c.check(maxViewScale(1) === 3 && maxViewScale(10) === 8, "max scale in [3, 8]");
c.check(defaultViewScale(false, 8, 4) === 1, "desktop stays 1");
c.check(defaultViewScale(true, 8, 2) === 2, "mobile uses min-cell scale");
c.check(markStrokeScale(false, 12) === 1, "desktop stroke scale 1");
c.check(markStrokeScale(true, 24) === 24 / MIN_CELL_PX, "mobile stroke follows cell");
c.check(MIN_CELL_PX === 48 && TAP_SLOP === 12, "gesture constants");

c.section("UA / touch");
c.check(isMobileUA("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)", 5), "iPhone");
c.check(isMobileUA("Mozilla/5.0 (iPad; CPU OS 17_0)", 5), "iPad");
c.check(isMobileUA("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)", 5), "iPadOS desktop UA + touches");
c.check(!isMobileUA("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)", 0), "mac trackpad is not pan");
c.check(isMobileUA("Mozilla/5.0 (Linux; Android 14)", 2), "Android");
c.check(touchDist({ clientX: 0, clientY: 0 }, { clientX: 3, clientY: 4 }) === 5, "pinch distance");
c.check(
  JSON.stringify(touchMid({ clientX: 0, clientY: 2 }, { clientX: 4, clientY: 6 })) ===
    JSON.stringify({ x: 2, y: 4 }),
  "pinch midpoint",
);

c.section("reveal / zoom");
{
  const fit = revealPanDelta({
    rectW: 400,
    rectH: 400,
    scaled: 200,
    cellSize: 20,
    viewScale: 2,
    viewTx: 0,
    viewTy: 0,
    row: 0,
    col: 0,
  });
  c.check(fit === null, "fully visible board does not pan");
  const edge = revealPanDelta({
    rectW: 200,
    rectH: 200,
    scaled: 400,
    cellSize: 20,
    viewScale: 2,
    viewTx: 0,
    viewTy: 0,
    row: 0,
    col: 0,
  });
  c.check(
    edge != null && edge.dx === 14 && edge.dy === 14,
    "cell on the origin edge is nudged in by inset",
    edge ? `${edge.dx},${edge.dy}` : "null",
  );
  const zoom = zoomTranslate({
    localX: 10,
    localY: 20,
    px: 50,
    py: 80,
    nextScale: 3,
    minScale: 1,
    maxScale: 8,
  });
  c.check(zoom.scale === 3 && zoom.tx === 50 - 30 && zoom.ty === 80 - 60, "zoom keeps the focal point");
}

c.finish();
