import type { GamePreview } from "../../platform/play";
import { scoreRecordsPane } from "../local-scores";
import { game2048En, game2048Zh } from "./i18n";
import { menuActions } from "./progress";
import { formatRun, loadScores } from "./scores";

/** Sync first-paint snapshot for the generic shell. Keep this file free of the session runtime. */
export const preview: GamePreview = (ctx) => {
  const ch = ctx.locale === "zh" ? game2048Zh : game2048En;
  return {
    phase: "menu",
    title: ch.setupTitle,
    hint: ch.setupHint,
    actions: menuActions(ch),
    records: scoreRecordsPane(loadScores(), {
      title: ch.historyTitle,
      bestLabel: ch.bestLabel,
      recentLabel: ch.recentLabel,
      format: (run) => formatRun(run, ch),
    }),
  };
};
