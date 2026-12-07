import {
  PING_MS,
  PONG_MS,
  WS_OPEN_MS,
  httpCloseEvent,
  type ClientCore,
} from "./client-core";
import { dispatchRaw } from "./client-dispatch";
import { startHttp } from "./client-http";
import { roomSocketUrl } from "./client-url";

export function openSocket(c: ClientCore): void {
  if (!c.roomId) return;
  c.intentionalClose = false;
  c.useHttp = false;
  c.droppingWs = false;
  const gen = ++c.generation;
  const ws = new WebSocket(roomSocketUrl(c.roomId));
  c.ws = ws;

  c.openTimer = setTimeout(() => {
    c.openTimer = null;
    if (c.generation !== gen || c.ws !== ws) return;
    if (ws.readyState === WebSocket.OPEN) return;
    try {
      ws.close(4000, "open timeout");
    } catch {
      /* ignore */
    }
  }, WS_OPEN_MS);

  ws.addEventListener("open", () => {
    if (c.generation !== gen || c.ws !== ws) return;
    if (c.openTimer) {
      clearTimeout(c.openTimer);
      c.openTimer = null;
    }
    c.openedOnce = true;
    c.wsFails = 0;
    startHeartbeat(c, gen, ws);
    c.handlers.onOpen?.();
  });

  ws.addEventListener("message", (event) => {
    if (c.generation !== gen || c.ws !== ws) return;
    if (typeof event.data !== "string") return;
    if (event.data === "pong") {
      clearPongWait(c);
      return;
    }
    if (event.data === "ping") return;
    dispatchRaw(c.handlers, event.data);
  });

  ws.addEventListener("close", (ev) => {
    if (c.ws === ws) c.ws = null;
    if (c.generation !== gen) return;
    stopHeartbeat(c);
    if (c.openTimer) {
      clearTimeout(c.openTimer);
      c.openTimer = null;
    }
    if (c.intentionalClose) {
      c.handlers.onClose?.(ev);
      return;
    }
    failWs(c, ev);
  });

  ws.addEventListener("error", () => {
    /* close follows */
  });
}

export function failWs(c: ClientCore, ev?: CloseEvent): void {
  if (c.intentionalClose || c.useHttp || c.droppingWs) return;
  c.droppingWs = true;
  closeWs(c, 4000, "retry");
  c.wsFails += 1;
  if (c.openedOnce) c.handlers.onClose?.(ev ?? httpCloseEvent());
  if (c.wsFails >= 2 || !c.openedOnce) {
    startHttp(c);
    return;
  }
  c.retryTimer = setTimeout(() => {
    c.retryTimer = null;
    if (c.intentionalClose || c.useHttp) return;
    openSocket(c);
  }, 800);
}

export function startHeartbeat(c: ClientCore, gen: number, ws: WebSocket): void {
  stopHeartbeat(c);
  c.pingTimer = setInterval(() => {
    if (c.generation !== gen || c.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send("ping");
    } catch {
      failWs(c);
      return;
    }
    clearPongWait(c);
    c.pongTimer = setTimeout(() => {
      c.pongTimer = null;
      if (c.generation !== gen || c.ws !== ws) return;
      try {
        ws.close(4000, "pong timeout");
      } catch {
        failWs(c);
      }
    }, PONG_MS);
  }, PING_MS);
}

export function clearPongWait(c: ClientCore): void {
  if (!c.pongTimer) return;
  clearTimeout(c.pongTimer);
  c.pongTimer = null;
}

export function stopHeartbeat(c: ClientCore): void {
  if (c.pingTimer) {
    clearInterval(c.pingTimer);
    c.pingTimer = null;
  }
  clearPongWait(c);
}

export function stopTimers(c: ClientCore): void {
  stopHeartbeat(c);
  if (c.openTimer) {
    clearTimeout(c.openTimer);
    c.openTimer = null;
  }
  if (c.retryTimer) {
    clearTimeout(c.retryTimer);
    c.retryTimer = null;
  }
}

export function closeWs(c: ClientCore, code: number, reason: string): void {
  const ws = c.ws;
  c.ws = null;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    try {
      ws.close(code, reason);
    } catch {
      /* ignore */
    }
  }
}
