import {
  HTTP_POLL_MS,
  HTTP_RETRY_MS,
  httpCloseEvent,
  joinPayload,
  sleep,
  type ClientCore,
  type HttpEnvelope,
} from "./client-core";
import { dispatchAll } from "./client-dispatch";
import { closeWs, stopHeartbeat } from "./client-ws";
import { roomHttpUrl } from "./client-url";

export function startHttp(c: ClientCore): void {
  if (c.intentionalClose || !c.roomId) return;
  stopHeartbeat(c);
  closeWs(c, 4000, "http fallback");
  c.useHttp = true;
  c.generation += 1;
  c.httpAbort?.abort();
  c.httpAbort = new AbortController();
  c.httpChain = Promise.resolve();
  c.httpDown = false;
  c.handlers.onOpen?.();
  void pollLoop(c);
}

export async function pollLoop(c: ClientCore): Promise<void> {
  const abort = c.httpAbort;
  while (!c.intentionalClose && c.useHttp && abort && !abort.signal.aborted) {
    await enqueueHttp(c, () => pollOnce(c));
    if (c.intentionalClose || !c.useHttp || abort.signal.aborted) return;
    await sleep(HTTP_POLL_MS, abort.signal);
  }
}

export async function pollOnce(c: ClientCore): Promise<void> {
  if (!c.roomId || c.intentionalClose || !c.useHttp) return;
  const playerId = c.joinOpts?.playerId;
  if (!playerId) return;
  try {
    const res = await fetch(roomHttpUrl(c.roomId, playerId), {
      method: "GET",
      cache: "no-store",
      signal: c.httpAbort?.signal,
    });
    if (!res.ok) throw new Error(`http poll ${res.status}`);
    const body = (await res.json()) as HttpEnvelope;
    if (body.resume) {
      noteHttpUp(c);
      if (c.joinOpts) await postMessage(c, "join", joinPayload(c), false);
      return;
    }
    noteHttpUp(c);
    dispatchAll(c.handlers, body.messages);
  } catch {
    if (c.intentionalClose || c.httpAbort?.signal.aborted) return;
    c.httpDown = true;
    c.handlers.onClose?.(httpCloseEvent());
    await sleep(HTTP_RETRY_MS, c.httpAbort?.signal);
  }
}

export function enqueueHttp(c: ClientCore, work: () => Promise<void>): Promise<void> {
  c.httpChain = c.httpChain.then(work, work);
  return c.httpChain;
}

export async function postMessage(
  c: ClientCore,
  type: string,
  payload: Record<string, unknown>,
  allowResume: boolean,
): Promise<void> {
  if (!c.roomId || c.intentionalClose || !c.useHttp) return;
  const playerId =
    c.joinOpts?.playerId || (typeof payload.playerId === "string" ? payload.playerId : "");
  try {
    const res = await fetch(roomHttpUrl(c.roomId, playerId || undefined), {
      method: "POST",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type, payload }),
      signal: c.httpAbort?.signal,
    });
    if (!res.ok) throw new Error(`http post ${res.status}`);
    const body = (await res.json()) as HttpEnvelope;
    if (body.resume && allowResume && type !== "join") {
      noteHttpUp(c);
      if (c.joinOpts) await postMessage(c, "join", joinPayload(c), false);
      await postMessage(c, type, payload, false);
      return;
    }
    noteHttpUp(c);
    dispatchAll(c.handlers, body.messages);
  } catch {
    if (c.intentionalClose || c.httpAbort?.signal.aborted) return;
    c.httpDown = true;
    c.handlers.onClose?.(httpCloseEvent());
  }
}

export function noteHttpUp(c: ClientCore): void {
  if (!c.httpDown) return;
  c.httpDown = false;
  c.handlers.onOpen?.();
}

export function stopHttp(c: ClientCore): void {
  c.useHttp = false;
  c.httpAbort?.abort();
  c.httpAbort = null;
  c.httpChain = Promise.resolve();
}
