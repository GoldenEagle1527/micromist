import {
  PING_INTERVAL_MS,
  notify,
  type McpSessionState,
  type RoomSocket,
} from "./mcp-session-state";

function nodeProcess(): { versions?: { node?: string } } | undefined {
  return (globalThis as { process?: { versions?: { node?: string } } }).process;
}

/** Node tests and stdio must not stay alive on the ping timer alone. Workers keep it. */
function unrefInNode(timer: ReturnType<typeof setTimeout>): void {
  if (!nodeProcess()?.versions?.node) return;
  const maybe = timer as { unref?: () => void };
  maybe.unref?.();
}

export function bindRoomSocket(ws: {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: string, handler: (event: { data?: unknown }) => void): void;
}): RoomSocket {
  const pending: string[] = [];
  let handler: ((data: string) => void) | null = null;
  let closeHandler: (() => void) | null = null;
  let closed = false;
  const emit = (data: string): void => {
    if (data === "ping" || data === "pong") return;
    if (handler) handler(data);
    else pending.push(data);
  };
  ws.addEventListener("message", (event) => {
    if (typeof event.data === "string") emit(event.data);
  });
  ws.addEventListener("close", () => {
    closed = true;
    closeHandler?.();
  });
  ws.addEventListener("error", () => {
    if (closed) return;
    closed = true;
    closeHandler?.();
  });
  return {
    send(data) {
      ws.send(data);
    },
    close() {
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    },
    onMessage(next) {
      handler = next;
      const queued = pending.splice(0, pending.length);
      for (const item of queued) next(item);
    },
    onClose(next) {
      closeHandler = next;
    },
  };
}

/** Browser/Node WebSocket client. The Worker dials with fetch instead. */
export function connectWebSocketUrl(url: string): Promise<RoomSocket> {
  const Ctor = (
    globalThis as unknown as {
      WebSocket?: new (url: string) => {
        send(data: string): void;
        close(code?: number, reason?: string): void;
        addEventListener(type: string, handler: (event: { data?: unknown }) => void): void;
      };
    }
  ).WebSocket;
  if (!Ctor) return Promise.reject(new Error("global WebSocket is unavailable"));
  return new Promise((resolve, reject) => {
    const ws = new Ctor(url);
    let settled = false;
    ws.addEventListener("open", () => {
      if (settled) return;
      settled = true;
      resolve(bindRoomSocket(ws));
    });
    ws.addEventListener("error", () => {
      if (settled) return;
      settled = true;
      reject(new Error("websocket failed"));
    });
  });
}

export function attachSocket(
  s: McpSessionState,
  socket: RoomSocket,
  onRaw: (raw: string) => void,
): void {
  s.socket = socket;
  s.socketOpen = true;
  socket.onMessage(onRaw);
  socket.onClose(() => {
    s.socketOpen = false;
    s.socket = null;
    stopPing(s);
    notify(s);
  });
  armPing(s);
}

function armPing(s: McpSessionState): void {
  stopPing(s);
  const tick = (): void => {
    if (!s.socketOpen || !s.socket) return;
    try {
      s.socket.send("ping");
    } catch {
      /* closed */
    }
    s.pingTimer = setTimeout(tick, PING_INTERVAL_MS);
    unrefInNode(s.pingTimer);
  };
  s.pingTimer = setTimeout(tick, PING_INTERVAL_MS);
  unrefInNode(s.pingTimer);
}

export function stopPing(s: McpSessionState): void {
  if (s.pingTimer === null) return;
  clearTimeout(s.pingTimer);
  s.pingTimer = null;
}

export function closeSocket(s: McpSessionState): void {
  stopPing(s);
  const socket = s.socket;
  s.socket = null;
  s.socketOpen = false;
  try {
    socket?.close();
  } catch {
    /* already closed */
  }
}

export function sendWire(s: McpSessionState, msg: unknown): void {
  s.socket?.send(JSON.stringify(msg));
}
