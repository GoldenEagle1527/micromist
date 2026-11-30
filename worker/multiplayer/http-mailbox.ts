import type { RoomSocket, SessionAttachment } from "./types";

/** Mark HTTP seats offline if they stop polling. Background tabs clamp timers. */
export const HTTP_STALE_MS = 45_000;

export type HttpWireMsg = {
  type: string;
  payload: Record<string, unknown>;
};

export class HttpMailbox implements RoomSocket {
  attachment: SessionAttachment | undefined;
  lastSeen = Date.now();
  private queue: string[] = [];
  private closed = false;

  send(data: string): void {
    if (this.closed) return;
    this.queue.push(data);
  }

  serializeAttachment(attachment: SessionAttachment): void {
    this.attachment = attachment;
  }

  deserializeAttachment(): SessionAttachment | undefined {
    return this.attachment;
  }

  close(): void {
    this.closed = true;
  }

  drainParsed(): HttpWireMsg[] {
    const raw = this.queue;
    this.queue = [];
    const out: HttpWireMsg[] = [];
    for (const item of raw) {
      try {
        const msg = JSON.parse(item) as { type?: unknown; payload?: unknown };
        if (typeof msg.type !== "string") continue;
        const payload =
          msg.payload && typeof msg.payload === "object"
            ? (msg.payload as Record<string, unknown>)
            : {};
        out.push({ type: msg.type, payload });
      } catch {
        /* skip */
      }
    }
    return out;
  }
}
