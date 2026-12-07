import { CliError } from "./errors.mjs";

export const INTERRUPT = Symbol("interrupt");
export const KEEPALIVE_MS = 20000;

export async function textOf(data) {
  if (typeof data === "string") return data;
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(data)) return data.toString("utf8");
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
  if (ArrayBuffer.isView(data)) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("utf8");
  }
  if (data && typeof data.text === "function") return data.text();
  return "";
}

export class AgentSocket {
  constructor(ws) {
    this.ws = ws;
    this.buf = [];
    this.seen = [];
    this.waiters = [];
    this.seq = 0;
    this.closed = false;
    this.stopping = false;
    this._interrupted = false;
    this.chain = Promise.resolve();
    ws.addEventListener("message", (ev) => {
      this.chain = this.chain.then(() => this._onMessage(ev.data)).catch(() => {});
    });
    ws.addEventListener("close", () => {
      this.closed = true;
      this._wake();
    });
  }

  async _onMessage(data) {
    const text = await textOf(data);
    if (!text || text === "ping" || text === "pong") return;
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== "string") return;
    this.seq += 1;
    msg._seq = this.seq;
    this.seen.push(msg);
    this.buf.push(msg);
    this._wake();
  }

  async idle() {
    for (let guard = 0; guard < 20; guard += 1) {
      const current = this.chain;
      await current;
      if (current === this.chain) return;
    }
  }

  highWater() {
    return this.seq;
  }

  interrupt() {
    this._interrupted = true;
    this._wake();
  }

  _wake() {
    for (const wake of [...this.waiters]) wake();
  }

  send(type, payload = {}) {
    this.ws.send(JSON.stringify({ type, payload }));
  }

  waitFor(pred, timeoutMs) {
    const take = () => {
      const index = this.buf.findIndex(pred);
      if (index < 0) return null;
      return this.buf.splice(index, 1)[0];
    };
    return new Promise((resolve, reject) => {
      let timer = null;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        this.waiters = this.waiters.filter((wake) => wake !== onMsg);
      };
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          cleanup();
          reject(new Error(`timeout after ${timeoutMs}ms`));
        }, timeoutMs);
      }
      const onMsg = () => {
        const msg = take();
        if (msg) {
          // A queued HTTP command stays in session.commands. Drop the wake
          // flag so the next wait does not spin, then the pump drains commands.
          this._interrupted = false;
          cleanup();
          resolve(msg);
          return;
        }
        if (this._interrupted) {
          this._interrupted = false;
          cleanup();
          resolve(INTERRUPT);
          return;
        }
        if (this.closed && !this.stopping) {
          cleanup();
          reject(new Error("websocket closed"));
        }
      };
      this.waiters.push(onMsg);
      onMsg();
    });
  }

  startKeepalive() {
    this.stopKeepalive();
    // Text frame "ping" is answered by the room's auto-response ("pong")
    // without waking game logic. Idle proxies drop a quiet socket.
    this._ping = setInterval(() => {
      if (this.closed || this.stopping) return;
      try {
        this.ws.send("ping");
      } catch {
        /* close handler reports the drop */
      }
    }, KEEPALIVE_MS);
    if (typeof this._ping.unref === "function") this._ping.unref();
  }

  stopKeepalive() {
    if (this._ping) clearInterval(this._ping);
    this._ping = null;
  }

  close() {
    this.stopping = true;
    this.stopKeepalive();
    try {
      this.ws.close();
    } catch {
      /* already closed */
    }
  }
}

export function connect(url, timeoutMs) {
  if (typeof WebSocket !== "function") {
    throw new CliError("global WebSocket is missing. Use Node 22+ or the Python client server.py.");
  }
  const ws = new WebSocket(url);
  const client = new AgentSocket(ws);
  const openTimeout = Math.min(timeoutMs > 0 ? timeoutMs : 20000, 20000);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.close();
      reject(new Error(`connect timeout ${url}`));
    }, openTimeout);
    ws.addEventListener("open", () => {
      clearTimeout(timer);
      resolve(client);
    });
    ws.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error(`websocket error ${url}`));
    });
  });
}

export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function retriable(err) {
  return /timeout|websocket|connect|ECONN|closed/i.test(String(err && err.message ? err.message : err));
}
