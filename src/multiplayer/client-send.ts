import type { ClientCore } from "./client-core";
import { enqueueHttp, postMessage } from "./client-http";

export function sendMessage(
  c: ClientCore,
  type: string,
  payload: Record<string, unknown> = {},
): boolean {
  if (c.useHttp && !c.intentionalClose) {
    void enqueueHttp(c, () => postMessage(c, type, payload, true));
    return true;
  }
  if (!c.ws || c.ws.readyState !== WebSocket.OPEN) return false;
  try {
    c.ws.send(JSON.stringify({ type, payload }));
    return true;
  } catch {
    return false;
  }
}
