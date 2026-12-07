export type ThemeColors = {
  background: string;
  gridLine: string;
  cellLight: string;
  cellDark: string;
  empty: string;
  red: string;
  blue: string;
  black: string;
  white: string;
  whiteEdge: string;
  dotShadow: string;
  hoverValid: string;
  hoverInvalid: string;
  redCellBg: string;
  blueCellBg: string;
  lastMove: string;
  explosion: string;
  path: string;
};

export const LIGHT_COLORS: ThemeColors = {
  background: "#f5f0e8",
  gridLine: "rgba(0, 0, 0, 0.06)",
  cellLight: "#faf7f2",
  cellDark: "#e8e0d4",
  empty: "#d4cec4",
  red: "#e53935",
  blue: "#1e88e5",
  black: "#1a1a1a",
  white: "#efe8d8",
  whiteEdge: "rgba(60, 40, 10, 0.28)",
  dotShadow: "rgba(0, 0, 0, 0.25)",
  hoverValid: "rgba(76, 175, 80, 0.25)",
  hoverInvalid: "rgba(244, 67, 54, 0.15)",
  redCellBg: "rgba(229, 57, 53, 0.15)",
  blueCellBg: "rgba(30, 136, 229, 0.15)",
  lastMove: "rgba(255, 165, 0, 0.8)",
  explosion: "rgba(255, 193, 7, 0.45)",
  path: "rgba(46, 125, 50, 0.95)",
};

export const DARK_COLORS: ThemeColors = {
  background: "#1a1a1e",
  gridLine: "rgba(255, 255, 255, 0.06)",
  cellLight: "#2a2a30",
  cellDark: "#222228",
  empty: "#3a3a42",
  red: "#ef5350",
  blue: "#42a5f5",
  black: "#0e0e10",
  white: "#efe8d8",
  whiteEdge: "rgba(255, 255, 255, 0.22)",
  dotShadow: "rgba(0, 0, 0, 0.5)",
  hoverValid: "rgba(76, 175, 80, 0.2)",
  hoverInvalid: "rgba(244, 67, 54, 0.15)",
  redCellBg: "rgba(239, 83, 80, 0.2)",
  blueCellBg: "rgba(66, 165, 245, 0.2)",
  lastMove: "rgba(255, 215, 0, 0.8)",
  explosion: "rgba(255, 213, 79, 0.4)",
  path: "rgba(129, 199, 132, 0.95)",
};

export function detectDarkTheme(): boolean {
  const html = document.documentElement;
  const dataTheme = html.getAttribute("data-theme");
  if (dataTheme === "dark") return true;
  if (dataTheme === "light") return false;

  const surface = getComputedStyle(html).getPropertyValue("--md-sys-color-surface").trim();
  if (!surface) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }

  const temp = document.createElement("div");
  temp.style.color = surface;
  document.body.appendChild(temp);
  const computed = getComputedStyle(temp).color;
  document.body.removeChild(temp);
  const match = computed.match(/\d+/g);
  if (match) {
    const r = Number(match[0]);
    const g = Number(match[1]);
    const b = Number(match[2]);
    return r * 0.299 + g * 0.587 + b * 0.114 < 128;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyThemeVars(el: HTMLElement, colors: ThemeColors): void {
  el.style.setProperty("--grid-bg", colors.background);
  el.style.setProperty("--grid-line", colors.gridLine);
  el.style.setProperty("--grid-cell-light", colors.cellLight);
  el.style.setProperty("--grid-cell-dark", colors.cellDark);
  el.style.setProperty("--grid-tint-red", colors.redCellBg);
  el.style.setProperty("--grid-tint-blue", colors.blueCellBg);
  el.style.setProperty("--grid-emphasis", colors.explosion);
  el.style.setProperty("--grid-ring-last", colors.lastMove);
  el.style.setProperty("--grid-ring-hint", colors.path);
  el.style.setProperty("--grid-hover-valid", colors.hoverValid);
  el.style.setProperty("--grid-hover-invalid", colors.hoverInvalid);
  el.style.setProperty("--grid-piece-red", colors.red);
  el.style.setProperty("--grid-piece-blue", colors.blue);
  el.style.setProperty("--grid-piece-black", colors.black);
  el.style.setProperty("--grid-piece-white", colors.white);
  el.style.setProperty("--grid-piece-neutral", colors.empty);
  el.style.setProperty("--grid-piece-shadow", colors.dotShadow);
  el.style.setProperty("--grid-piece-white-edge", colors.whiteEdge);
}
