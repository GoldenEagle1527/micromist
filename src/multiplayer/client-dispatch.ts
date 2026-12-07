import type { CommonHandlers, HttpEnvelope } from "./client-core";

export type { CommonHandlers };

export function dispatchAll(handlers: CommonHandlers, messages: HttpEnvelope["messages"]): void {
  if (!messages) return;
  for (const msg of messages) {
    if (!msg || typeof msg.type !== "string") continue;
    const payload =
      msg.payload && typeof msg.payload === "object"
        ? (msg.payload as Record<string, unknown>)
        : {};
    dispatch(handlers, msg.type, payload);
  }
}

export function dispatchRaw(handlers: CommonHandlers, raw: string): void {
  let msg: { type?: string; payload?: unknown };
  try {
    msg = JSON.parse(raw) as { type?: string; payload?: unknown };
  } catch {
    return;
  }
  if (!msg.type) return;
  const payload = (
    msg.payload && typeof msg.payload === "object" ? msg.payload : {}
  ) as Record<string, unknown>;
  dispatch(handlers, msg.type, payload);
}

export function dispatch(handlers: CommonHandlers, type: string, payload: Record<string, unknown>): void {
  switch (type) {
    case "welcome":
      handlers.onWelcome?.(payload as never);
      break;
    case "room":
      handlers.onRoom?.(payload as never);
      break;
    case "error":
      handlers.onError?.(payload as never);
      break;
    case "peer_left":
      handlers.onPeerLeft?.(payload as never);
      break;
    case "room_closed":
      handlers.onRoomClosed?.(payload as never);
      break;
    default:
      handlers.onMessage?.(type, payload);
      break;
  }
}
