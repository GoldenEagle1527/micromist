import type { GameSnapshot, PlayChrome, SessionContext } from "../../platform/play";
import { game2048En, game2048Zh, type Game2048Dict } from "./i18n";
import { menuActions } from "./progress";
import { scoreRecordsPane } from "../local-scores";
import { formatRun } from "./scores";
import type { Game2048PlayState } from "./play-state";

const CHROME_SCORE = "#f2b179";
const CHROME_BEST = "#edc22e";

export function dict(locale: SessionContext["locale"]): Game2048Dict {
  return locale === "zh" ? game2048Zh : game2048En;
}

export function scoreChrome(
  score: number,
  best: number,
  over: boolean,
  won: boolean,
  resetKey: number,
): PlayChrome {
  let active: PlayChrome["active"] = "left";
  if (over) active = "none";
  else if (won) active = "both";
  return {
    resetKey,
    left: { color: CHROME_SCORE, value: String(score) },
    right: { color: CHROME_BEST, value: String(best) },
    active,
  };
}

export function snapshot(s: Game2048PlayState): GameSnapshot {
  const ch = dict(s.ctx.locale);
  if (s.phase === "menu") {
    return {
      phase: "menu",
      title: ch.setupTitle,
      hint: ch.setupHint,
      actions: menuActions(ch),
      records: scoreRecordsPane(s.scores, {
        title: ch.historyTitle,
        bestLabel: ch.bestLabel,
        recentLabel: ch.recentLabel,
        format: (run) => formatRun(run, ch),
      }),
    };
  }

  const state = s.state;
  const best = s.scores.best?.score ?? 0;
  const over = state?.over === true;
  const won = state?.won === true;
  return {
    phase: "play",
    chrome: scoreChrome(state?.score ?? 0, best, over, won, s.matchEpoch),
    status: over ? ch.overModalTitle : undefined,
    actions: [
      {
        id: "new-game",
        label: ch.newGame,
        kind: "ghost",
        disabled: Boolean(s.dialog),
        confirm: over
          ? undefined
          : {
              title: ch.confirmNewTitle,
              body: ch.confirmNewBody,
              ok: ch.confirmOk,
              cancel: ch.confirmCancel,
            },
      },
      {
        id: "setup",
        label: ch.adjustSettings,
        kind: "ghost",
        disabled: Boolean(s.dialog),
      },
    ],
    dialog: s.dialog,
  };
}
