/**
 * Shared local best + recent-run store for solo games.
 *
 * IndexedDB via `game-store` (key `"scores"`). Games supply parse + compare
 * and call `record` / `touchBest` from their own rules; they do not reimplement
 * load, save, or the recent cap. Online / room play should not write here.
 */
import { gameStoreGet, gameStoreSet } from "../lib/game-store";
import type { RecordRow, RecordsPane } from "../platform/play/types";

export const SCORE_STORE_KEY = "scores";
export const MAX_RECENT_SCORES = 10;
export const EMPTY_SCORE_SLOT = "—";

export type ScoreRunBase = {
  at: number;
};

export type ScoreBoardState<T> = {
  best: T | null;
  /** Newest first; capped at MAX_RECENT_SCORES. */
  recent: T[];
};

export type ScoreStore<T extends ScoreRunBase> = {
  load: () => ScoreBoardState<T>;
  record: (run: T) => { scores: ScoreBoardState<T>; isNewBest: boolean };
  /** Update best without appending a finished run (in-progress high score). */
  touchBest: (run: T) => { scores: ScoreBoardState<T>; isNewBest: boolean };
};

export function createScoreStore<T extends ScoreRunBase>(opts: {
  game: string;
  parse: (raw: unknown) => T | null;
  isBetter: (candidate: T, current: T | null) => boolean;
  maxRecent?: number;
}): ScoreStore<T> {
  const maxRecent = opts.maxRecent ?? MAX_RECENT_SCORES;

  const empty = (): ScoreBoardState<T> => ({ best: null, recent: [] });

  const coerce = (raw: unknown): ScoreBoardState<T> => {
    if (raw == null || typeof raw !== "object") return empty();
    const parsed = raw as Partial<ScoreBoardState<T>>;
    const best = parsed.best != null ? opts.parse(parsed.best) : null;
    const recent = Array.isArray(parsed.recent)
      ? parsed.recent.map(opts.parse).filter((run): run is T => run != null).slice(0, maxRecent)
      : [];
    return { best, recent };
  };

  const load = (): ScoreBoardState<T> => {
    try {
      return coerce(gameStoreGet(opts.game, SCORE_STORE_KEY));
    } catch {
      return empty();
    }
  };

  const save = (scores: ScoreBoardState<T>): void => {
    try {
      gameStoreSet(opts.game, SCORE_STORE_KEY, {
        best: scores.best,
        recent: scores.recent.slice(0, maxRecent),
      });
    } catch {
      /* quota / private — caller still holds the in-memory board */
    }
  };

  const record = (run: T): { scores: ScoreBoardState<T>; isNewBest: boolean } => {
    const prev = load();
    const isNewBest = opts.isBetter(run, prev.best);
    const scores: ScoreBoardState<T> = {
      best: isNewBest ? run : prev.best,
      recent: [run, ...prev.recent].slice(0, maxRecent),
    };
    save(scores);
    return { scores, isNewBest };
  };

  const touchBest = (run: T): { scores: ScoreBoardState<T>; isNewBest: boolean } => {
    const prev = load();
    if (!opts.isBetter(run, prev.best)) return { scores: prev, isNewBest: false };
    const scores: ScoreBoardState<T> = { best: run, recent: prev.recent };
    save(scores);
    return { scores, isNewBest: true };
  };

  return { load, record, touchBest };
}

export type ScoreRowCopy = {
  title: string;
  meta?: string;
  badge?: string;
};

/** Build the shell records pane: 1 best slot + N recent slots. */
export function scoreRecordsPane<T extends ScoreRunBase>(
  scores: ScoreBoardState<T>,
  opts: {
    title: string;
    bestLabel: string;
    recentLabel: string;
    emptySlot?: string;
    recentSlots?: number;
    format: (run: T) => ScoreRowCopy;
  },
): RecordsPane {
  const recentSlots = opts.recentSlots ?? MAX_RECENT_SCORES;
  const bestAt = scores.best?.at;
  const toRow = (run: T, id: string, markBest: boolean): RecordRow => ({
    id,
    ...opts.format(run),
    best: markBest,
  });
  return {
    title: opts.title,
    bestLabel: opts.bestLabel,
    recentLabel: opts.recentLabel,
    emptySlot: opts.emptySlot ?? EMPTY_SCORE_SLOT,
    recentSlots,
    best: scores.best ? toRow(scores.best, `best-${scores.best.at}`, true) : null,
    recent: scores.recent.map((run, index) =>
      toRow(run, `recent-${index}-${run.at}`, bestAt != null && run.at === bestAt),
    ),
  };
}
