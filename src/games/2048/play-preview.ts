import type { GamePreview } from "../../platform/play";
import { game2048En, game2048Zh } from "./i18n";
import { menuActions } from "./progress";

/** Sync first-paint snapshot for the generic shell. Keep this file free of the session runtime. */
export const preview: GamePreview = (ctx) => {
  const ch = ctx.locale === "zh" ? game2048Zh : game2048En;
  return {
    phase: "menu",
    title: ch.setupTitle,
    hint: ch.setupHint,
    actions: menuActions(ch),
    records: {
      title: ch.historyTitle,
      empty: ch.emptyHistory,
      groups: [
        { id: "best", label: ch.bestLabel, rows: [] },
        { id: "recent", label: ch.recentLabel, rows: [] },
      ],
    },
  };
};
