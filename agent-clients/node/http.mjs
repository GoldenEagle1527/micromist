import http from "node:http";
import { CliError } from "./errors.mjs";
import { PORT_SPAN, httpOriginFrom } from "./cli.mjs";
import {
  parseJsonObject,
  parseMoveBody,
  parseSeatBody,
  parseTimeoutQuery,
  snapshot,
  waitMatches,
} from "./protocol.mjs";
import { emit, requestExit, runtime } from "./runtime.mjs";
import { attachRoom, enqueue } from "./session.mjs";

export function waitForEvent(args, state, target, timeoutSec) {
  const finish = (status, body, waiter) => {
    if (waiter) {
      if (waiter.timer) clearTimeout(waiter.timer);
      const index = runtime.httpWaiters.indexOf(waiter);
      if (index >= 0) runtime.httpWaiters.splice(index, 1);
    }
    return { status, body };
  };
  return new Promise((resolve) => {
    const waiter = {
      timer: null,
      check() {
        if (!waitMatches(state, target)) return false;
        const ok = state.lastEvent !== "error" && state.lastEvent !== "room_closed" && state.lastEvent !== "timeout" && !state.fatal;
        resolve(finish(200, snapshot(args, state, ok), waiter));
        return true;
      },
    };
    if (waiter.check()) return;
    if (timeoutSec === 0) {
      const body = snapshot(args, state, false, { event: "timeout", error: "timeout" });
      resolve(finish(408, body, null));
      return;
    }
    if (timeoutSec != null && timeoutSec > 0) {
      waiter.timer = setTimeout(() => {
        const body = snapshot(args, state, false, { event: "timeout", error: "timeout" });
        resolve(finish(408, body, waiter));
      }, Math.round(timeoutSec * 1000));
    }
    runtime.httpWaiters.push(waiter);
  });
}

export function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 65536) {
        reject(new CliError("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function sendJson(res, status, obj, done) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
  });
  res.end(body, () => {
    if (done) done();
  });
}

export async function originFetch(args, pathname, accept) {
  const origin = httpOriginFrom(args);
  const res = await fetch(`${origin}${pathname}`, { headers: { accept: accept || "application/json, text/markdown, */*" } });
  const text = await res.text();
  return { status: res.status, contentType: res.headers.get("content-type") || "text/plain; charset=utf-8", text };
}

export function sendRaw(res, status, contentType, text) {
  res.writeHead(status, {
    "content-type": contentType,
    "content-length": Buffer.byteLength(text),
    "cache-control": "no-store",
  });
  res.end(text);
}

export async function handleHttp(session, req, res) {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const route = url.pathname;
  const method = req.method || "GET";
  if (method === "GET" && route === "/games") {
    const fetched = await originFetch(session.args, "/agent-guide");
    sendRaw(res, fetched.status, fetched.contentType, fetched.text);
    return;
  }
  const gameMatch = /^\/games\/([a-z0-9-]+)$/.exec(route);
  if (method === "GET" && gameMatch) {
    const fetched = await originFetch(session.args, `/agent-guide/${gameMatch[1]}`);
    sendRaw(res, fetched.status, fetched.contentType, fetched.text);
    return;
  }
  if (method === "POST" && route === "/session") {
    const text = await readBody(req);
    const body = parseJsonObject(text, "session");
    const args = session.args;
    if (typeof body.game === "string") args.game = body.game.trim().toLowerCase();
    if (typeof body.action === "string") args.command = body.action.trim();
    if (typeof body.code === "string") args.code = body.code.trim().toLowerCase();
    if (typeof body.seat === "string") args.seat = body.seat.trim().toLowerCase();
    if (typeof body.name === "string") args.name = body.name;
    if (body.config && typeof body.config === "object") args.config = body.config;
    if (typeof body.url === "string") args.url = body.url;
    if (!args.command) args.command = args.seat ? "claim_seat" : "create_room";
    await attachRoom(session);
    sendJson(res, 200, snapshot(args, session.state, true));
    return;
  }
  if (method === "GET" && route === "/state") {
    const ok = session.state.lastEvent !== "error" && session.state.lastEvent !== "room_closed" && !session.state.fatal;
    sendJson(res, 200, snapshot(session.args, session.state, ok));
    return;
  }
  if (method === "GET" && route === "/wait") {
    const target = url.searchParams.get("event") || "your_turn";
    const timeoutSec = parseTimeoutQuery(url.searchParams.get("timeout"));
    const result = await waitForEvent(session.args, session.state, target, timeoutSec);
    sendJson(res, result.status, result.body);
    return;
  }
  if (
    method === "POST" &&
    (route === "/move" ||
      route === "/seat" ||
      route === "/config" ||
      route === "/surrender" ||
      route === "/rematch" ||
      route === "/shutdown")
  ) {
    if (route === "/shutdown") {
      const body = snapshot(session.args, session.state, true, { event: "shutdown" });
      body.event = "shutdown";
      body.ok = true;
      sendJson(res, 200, body, () => requestExit(0));
      return;
    }
    if (!session.sock) throw new CliError("no room session; POST /session first");
    const text = await readBody(req);
    let queued;
    if (route === "/move") queued = enqueue(session, "move", parseMoveBody(text));
    else if (route === "/seat") queued = enqueue(session, "seat", parseSeatBody(text));
    else if (route === "/surrender") queued = enqueue(session, "surrender", {});
    else if (route === "/rematch") queued = enqueue(session, "rematch", {});
    else queued = enqueue(session, "config", parseJsonObject(text, "config"));
    const result = await queued;
    sendJson(res, result.status, result.body, () => {
      if (result.exitCode != null) requestExit(result.exitCode);
    });
    return;
  }
  if (
    route === "/state" ||
    route === "/wait" ||
    route === "/move" ||
    route === "/seat" ||
    route === "/config" ||
    route === "/session" ||
    route === "/games" ||
    route === "/surrender" ||
    route === "/rematch" ||
    route === "/shutdown"
  ) {
    sendJson(res, 405, { ok: false, error: "method not allowed" });
    return;
  }
  sendJson(res, 404, { ok: false, error: "not found" });
}

export function listenOnFreePort(server, startPort) {
  return new Promise((resolve, reject) => {
    let port = startPort;
    const last = startPort + PORT_SPAN - 1;
    const onError = (err) => {
      if (err && err.code === "EADDRINUSE" && port < last) {
        port += 1;
        server.listen(port, "127.0.0.1");
        return;
      }
      server.off("error", onError);
      reject(err);
    };
    server.on("error", onError);
    server.once("listening", () => {
      server.off("error", onError);
      resolve(port);
    });
    server.listen(port, "127.0.0.1");
  });
}

export function listenAndServe(session, announce) {
  const server = http.createServer((req, res) => {
    handleHttp(session, req, res).catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      if (!res.headersSent) sendJson(res, 400, snapshot(session.args, session.state, false, { error: message }));
      else res.destroy();
    });
  });
  server.requestTimeout = 0;
  server.headersTimeout = 0;
  server.timeout = 0;
  server.keepAliveTimeout = 5000;
  runtime.httpServer = server;
  return listenOnFreePort(server, session.args.port).then((port) => {
    const base = `http://127.0.0.1:${port}`;
    session.state.listenPort = port;
    session.state.listenBase = base;
    if (announce) emit(session.args, session.state, "listening", { ok: true, port, base });
  });
}
