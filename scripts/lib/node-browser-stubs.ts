/**
 * Minimal browser globals so session modules can load under Node.
 * Import this before any play.ts. Does not implement a real DOM or WebSocket.
 */
const memory = new Map<string, string>();

const localStorageStub: Storage = {
  get length() {
    return memory.size;
  },
  clear() {
    memory.clear();
  },
  getItem(key: string) {
    return memory.has(key) ? memory.get(key)! : null;
  },
  key(index: number) {
    return [...memory.keys()][index] ?? null;
  },
  removeItem(key: string) {
    memory.delete(key);
  },
  setItem(key: string, value: string) {
    memory.set(key, String(value));
  },
};

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly url: string;
  readyState = FakeWebSocket.CONNECTING;
  constructor(url: string) {
    this.url = url;
  }
  send(_data?: unknown): void {}
  close(_code?: number, _reason?: string): void {
    this.readyState = FakeWebSocket.CLOSED;
  }
  addEventListener(_type: string, _fn: EventListenerOrEventListenerObject): void {}
  removeEventListener(_type: string, _fn: EventListenerOrEventListenerObject): void {}
}

const locationStub = {
  protocol: "https:",
  host: "test.local",
  hostname: "test.local",
  origin: "https://test.local",
  href: "https://test.local/",
  pathname: "/",
  search: "",
  hash: "",
};

const windowStub = {
  location: locationStub,
  localStorage: localStorageStub,
  addEventListener() {},
  removeEventListener() {},
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  queueMicrotask,
};

const g = globalThis as typeof globalThis & {
  window?: typeof windowStub;
  localStorage?: Storage;
  location?: typeof locationStub;
  WebSocket?: typeof FakeWebSocket;
  document?: { documentElement: { getAttribute: (name: string) => string | null } };
};

if (!g.localStorage) g.localStorage = localStorageStub;
if (!g.location) g.location = locationStub;
if (!g.window) g.window = windowStub;
if (typeof g.WebSocket === "undefined") g.WebSocket = FakeWebSocket;
if (!g.document) {
  g.document = {
    documentElement: {
      getAttribute: () => null,
    },
  };
}
