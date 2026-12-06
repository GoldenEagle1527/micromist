/** Persisted best + recent run history for 2048 (IndexedDB via game-store). */

import { gameStoreGet, gameStoreSet } from "../../lib/game-store";
import { maxTile } from "./engine";

export type Game2048RunRecord = {
  score: number;
  maxTile: number;
  at: number;
  durationMs?: number;
  won?: boolean;
};

export type Game2048Scores = {
  best: Game2048RunRecord | null;
  /** Newest first; capped at MAX_RECENT. */
  recent: Game2048RunRecord[];
};

export const GAME_2048 = "2048";
export const SCORES_STORE_KEY = "scores";
export const MAX_RECENT = 10;

function emptyScores(): Game2048Scores {
  return { best: null, recent: [] };
}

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

function coerceScores(raw: unknown): Game2048Scores {
  if (raw == null || typeof raw !== "object") return emptyScores();
  const parsed = raw as Partial<Game2048Scores>;
  const best = parsed.best != null ? parseRun(parsed.best) : null;
  const recent = Array.isArray(parsed.recent)
    ? parsed.recent
        .map(parseRun)
        .filter((r): r is Game2048RunRecord => r != null)
        .slice(0, MAX_RECENT)
    : [];
  return { best, recent };
}

export function loadScores(): Game2048Scores {
  try {
    return coerceScores(gameStoreGet(GAME_2048, SCORES_STORE_KEY));
  } catch {
    return emptyScores();
  }
}

export function saveScores(scores: Game2048Scores): boolean {
  try {
    gameStoreSet(GAME_2048, SCORES_STORE_KEY, {
      best: scores.best,
      recent: scores.recent.slice(0, MAX_RECENT),
    });
    return true;
  } catch {
    return false;
  }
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
  const next: Game2048Scores = {
    best: candidate,
    recent: scores.recent,
  };
  saveScores(next);
  return next;
}

/**
 * Append a finished run. Caps recent at 10 (newest first).
 * Best: higher score wins; equal score → keep newer.
 */
export function recordRun(run: Game2048RunRecord): {
  scores: Game2048Scores;
  isNewBest: boolean;
} {
  const prev = loadScores();
  const isNewBest = isBetterRun(run, prev.best);
  const scores: Game2048Scores = {
    best: isNewBest ? run : prev.best,
    recent: [run, ...prev.recent].slice(0, MAX_RECENT),
  };
  saveScores(scores);
  return { scores, isNewBest };
}
