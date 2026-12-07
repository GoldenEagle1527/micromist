import { gameStoreGet, gameStoreSet } from "../lib/game-store";

/**
 * Stable per-game player id in IndexedDB (`game` / `playerId`).
 * `storageKey` retained for call-site compat; ignored when `gameSlug` is passed
 * via the explosive wrapper — prefer getOrCreatePlayerIdForGame.
 */
export function getOrCreatePlayerIdForGame(gameSlug: string): string {
  try {
    const existing = gameStoreGet<string>(gameSlug, "playerId");
    if (typeof existing === "string" && existing.length > 0) return existing;
    const id = crypto.randomUUID();
    gameStoreSet(gameSlug, "playerId", id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/** @deprecated pass game slug via getOrCreatePlayerIdForGame */
export function getOrCreatePlayerId(storageKey: string): string {
  // Infer slug from legacy key micromist.<slug>.playerId
  const m = /^micromist\.([^.]+)\.playerId$/.exec(storageKey);
  const slug = m?.[1] ?? "_platform";
  return getOrCreatePlayerIdForGame(slug);
}
