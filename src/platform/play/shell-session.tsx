/**
 * Load a GamePlayModule, keep a session, and overlay preview params until it exists.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { overlayParamFields, type SessionCall } from "./shell-logic";
import type {
  GamePlayModule,
  GamePreview,
  GameSession,
  GameSnapshot,
  SessionContext,
} from "./types";

export type { SessionCall };

export function useLoadedModule(load: () => Promise<GamePlayModule>): GamePlayModule | null {
  const [module, setModule] = useState<GamePlayModule | null>(null);
  useEffect(() => {
    let cancelled = false;
    void load().then((next) => {
      if (!cancelled) setModule(next);
    });
    return () => {
      cancelled = true;
    };
  }, [load]);
  return module;
}

export type PlaySessionBind = {
  load: () => Promise<GamePlayModule>;
  preview: GamePreview;
  locale: SessionContext["locale"];
  pathname: string;
  search: string;
  searchParams: URLSearchParams;
  setSearchParams: (next: Record<string, string>, opts?: { replace?: boolean }) => void;
  blockSession: boolean;
};

export function usePlaySession(bind: PlaySessionBind): {
  session: GameSession | null;
  snapshot: GameSnapshot;
  runSession: (call: SessionCall) => void;
  setParamValue: (id: string, value: string | number) => void;
} {
  const module = useLoadedModule(bind.load);
  const setSearchRef = useRef(bind.setSearchParams);
  setSearchRef.current = bind.setSearchParams;

  const ctxRef = useRef<SessionContext>({
    locale: bind.locale,
    path: bind.pathname,
    origin: typeof window !== "undefined" ? window.location.origin : "",
    search: bind.searchParams,
    setSearch: (next, opts) => {
      const record: Record<string, string> = {};
      next.forEach((value, key) => {
        record[key] = value;
      });
      setSearchRef.current(record, { replace: opts?.replace ?? true });
    },
  });
  ctxRef.current.locale = bind.locale;
  ctxRef.current.path = bind.pathname;
  ctxRef.current.search = bind.searchParams;
  if (typeof window !== "undefined") ctxRef.current.origin = window.location.origin;

  const session = useMemo(() => {
    if (!module || bind.blockSession) return null;
    return module.createSession(ctxRef.current);
  }, [module, bind.blockSession]);

  useEffect(() => {
    session?.syncContext();
  }, [session, bind.locale, bind.pathname, bind.search]);

  useEffect(() => () => session?.destroy(), [session]);

  const snapshotCache = useRef<{ session: GameSession; value: GameSnapshot } | null>(null);
  if (session && snapshotCache.current?.session !== session) {
    snapshotCache.current = { session, value: session.snapshot() };
  }
  if (!session) snapshotCache.current = null;

  const liveSnapshot: GameSnapshot | null = useSyncExternalStore(
    (listener) => {
      if (!session) return () => undefined;
      return session.subscribe(() => {
        snapshotCache.current = { session, value: session.snapshot() };
        listener();
      });
    },
    () => (session && snapshotCache.current ? snapshotCache.current.value : null),
    () => (session && snapshotCache.current ? snapshotCache.current.value : null),
  );

  const pendingCalls = useRef<SessionCall[]>([]);
  const [paramOverrides, setParamOverrides] = useState<Record<string, string | number>>({});

  useEffect(() => {
    if (!session) return;
    const queued = pendingCalls.current;
    pendingCalls.current = [];
    for (const [id, value] of Object.entries(paramOverrides)) {
      session.setParam(id, value);
    }
    if (Object.keys(paramOverrides).length > 0) setParamOverrides({});
    for (const call of queued) call(session);
    // Flush only when the session first becomes available.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const runSession = (call: SessionCall) => {
    if (session) {
      call(session);
      return;
    }
    pendingCalls.current.push(call);
  };

  const previewSnapshot = useMemo(
    () => bind.preview(ctxRef.current),
    [bind.preview, bind.locale, bind.pathname, bind.search],
  );

  const liveOrPreview = liveSnapshot ?? previewSnapshot;
  const snapshot =
    !liveSnapshot && liveOrPreview.params && Object.keys(paramOverrides).length > 0
      ? overlayParamFields(liveOrPreview, paramOverrides)
      : liveOrPreview;

  const setParamValue = (id: string, value: string | number) => {
    if (!session) setParamOverrides((prev) => ({ ...prev, [id]: value }));
    runSession((current) => current.setParam(id, value));
  };

  return { session, snapshot, runSession, setParamValue };
}
