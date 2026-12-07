/** Chroma Slide run shape + compare. Persistence is the shared score store. */

import { normalizePresetId, type PresetId } from "./engine";
import type { ChromaDict } from "./i18n";
import { createScoreStore, type ScoreBoardState } from "../local-scores";

export type ChromaRunRecord = {
  steps: number;
  preset: PresetId;
  at: number;
  durationMs?: number;
};

export type ChromaScores = ScoreBoardState<ChromaRunRecord>;

function parseRun(raw: unknown): ChromaRunRecord | null {
  if (raw == null || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.steps !== "number" || !Number.isFinite(o.steps) || o.steps < 0) {
    return null;
  }
  const preset = normalizePresetId(o.preset);
  if (preset == null) return null;
  if (typeof o.at !== "number" || !Number.isFinite(o.at)) return null;
  const run: ChromaRunRecord = {
    steps: Math.floor(o.steps),
    preset,
    at: o.at,
  };
  if (
    typeof o.durationMs === "number" &&
    Number.isFinite(o.durationMs) &&
    o.durationMs >= 0
  ) {
    run.durationMs = o.durationMs;
  }
  return run;
}

/** Prefer fewer steps; on tie keep the newer run (`at`). */
export function isBetterRun(
  candidate: ChromaRunRecord,
  current: ChromaRunRecord | null,
): boolean {
  if (!current) return true;
  if (candidate.steps < current.steps) return true;
  if (candidate.steps > current.steps) return false;
  return candidate.at >= current.at;
}

const store = createScoreStore<ChromaRunRecord>({
  game: "chroma-slide",
  parse: parseRun,
  isBetter: isBetterRun,
});

export function loadScores(): ChromaScores {
  return store.load();
}

export function recordWin(run: ChromaRunRecord): {
  scores: ChromaScores;
  isNewBest: boolean;
} {
  return store.record(run);
}

export function formatRun(run: ChromaRunRecord, ch: ChromaDict) {
  return {
    title: `${ch.stepsCount(run.steps)} · ${ch[run.preset]}`,
    meta: [ch.playedAt(run.at), run.durationMs != null ? ch.durationLabel(run.durationMs) : ""]
      .filter(Boolean)
      .join(" · "),
  };
}
