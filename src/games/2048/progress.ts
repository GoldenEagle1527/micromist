/** Unfinished 2048 board persist (IndexedDB via local-persist). */
import type { ShellAction } from "../../platform/play";
import { clearLocalProgress, loadLocalProgress, saveLocalProgress } from "../local-persist";
import { parseState, type GameState } from "./engine";
import type { Game2048Dict } from "./i18n";

export const SLUG = "2048";

export type Game2048Persist = {
  screen: "playing";
  state: GameState;
  wonDialogShown: boolean;
  startedAt: number | null;
};

export function loadUnfinishedProgress(): Game2048Persist | null {
  const data = loadLocalProgress<Game2048Persist>(SLUG);
  if (!data || data.screen !== "playing") return null;
  const state = parseState(data.state);
  if (!state || state.over) {
    if (state?.over) clearLocalProgress(SLUG);
    return null;
  }
  return {
    screen: "playing",
    state,
    wonDialogShown: data.wonDialogShown === true || state.won,
    startedAt: typeof data.startedAt === "number" ? data.startedAt : null,
  };
}

export function saveUnfinishedProgress(data: Game2048Persist): void {
  if (data.state.over) {
    clearLocalProgress(SLUG);
    return;
  }
  saveLocalProgress<Game2048Persist>(SLUG, data);
}

export function clearUnfinishedProgress(): void {
  clearLocalProgress(SLUG);
}

export function menuActions(ch: Game2048Dict): ShellAction[] {
  const saved = loadUnfinishedProgress();
  if (!saved) return [{ id: "start", label: ch.start, kind: "primary" }];
  return [
    {
      id: "new-game",
      label: ch.newGame,
      kind: "ghost",
      confirm: {
        title: ch.confirmNewTitle,
        body: ch.confirmNewBody,
        ok: ch.confirmOk,
        cancel: ch.confirmCancel,
      },
    },
    { id: "resume", label: ch.continueGame, kind: "primary" },
  ];
}
