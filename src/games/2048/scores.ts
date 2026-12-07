/** 2048 run shape + compare. Persistence is the shared score store. */

import { maxTile } from "./engine";
import type { Game2048Dict } from "./i18n";
import { createScoreStore, type ScoreBoardState } from "../local-scores";

export type Game2048RunRecord = {
  score: number;
  maxTile: number;
  at: number;
  durationMs?: number;
  won?: boolean;
};

export type Game2048Scores = ScoreBoardState<Game2048RunRecord>;

function parseRun(raw: unknown): Game2048RunRecord | null {
  if (raw == null || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.score !== "number" || !Number.isFinite(o.score) || o.score < 0) {
    return null;
  }
  if (typeof o.maxTile !== "number" || !Number.isInteger(o.maxTile) || o.maxTile < 0) {
    return null;
  }
  if (typeof o.at !== "number" || !Number.isFinite(o.at)) return null;
  const run: Game2048RunRecord = {
    score: Math.floor(o.score),
    maxTile: o.maxTile,
    at: o.at,
  };
  if (
    typeof o.durationMs === "number" &&
    Number.isFinite(o.durationMs) &&
    o.durationMs >= 0
  ) {
    run.durationMs = o.durationMs;
  }
  if (o.won === true) run.won = true;
  return run;
}

/** Higher score wins; on tie keep the newer run (`at`). */
export function isBetterRun(
  candidate: Game2048RunRecord,
  current: Game2048RunRecord | null,
): boolean {
  if (!current) return true;
  if (candidate.score > current.score) return true;
  if (candidate.score < current.score) return false;
  return candidate.at >= current.at;
}

const store = createScoreStore<Game2048RunRecord>({
  game: "2048",
  parse: parseRun,
  isBetter: isBetterRun,
});

export function loadScores(): Game2048Scores {
  return store.load();
}

export function recordRun(run: Game2048RunRecord): {
  scores: Game2048Scores;
  isNewBest: boolean;
} {
  return store.record(run);
}

export function liveBestFromScore(
  scores: Game2048Scores,
  score: number,
  board: number[],
  at: number,
): Game2048Scores {
  const candidate: Game2048RunRecord = {
    score,
    maxTile: maxTile(board),
    at,
  };
  if (!isBetterRun(candidate, scores.best)) return scores;
  return store.touchBest(candidate).scores;
}

export function formatRun(run: Game2048RunRecord, ch: Game2048Dict) {
  return {
    title: `${ch.scoreCount(run.score)} · ${ch.maxTileLabel(run.maxTile)}`,
    meta: [ch.playedAt(run.at), run.durationMs != null ? ch.durationLabel(run.durationMs) : ""]
      .filter(Boolean)
      .join(" · "),
    badge: run.won ? ch.winModalTitle : undefined,
  };
}
