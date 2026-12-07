import { normalizeUserName, readUserName } from "../lib/user-name";
import { joinPayload, type ClientCore, type JoinOpts } from "./client-core";
import { sendMessage } from "./client-send";

export function sendJoin(c: ClientCore): boolean {
  if (!c.joinOpts) return false;
  return sendMessage(c, "join", joinPayload(c));
}

export function join(c: ClientCore, opts: JoinOpts): boolean {
  const name = normalizeUserName(opts.name ?? "") ?? readUserName() ?? "Player";
  c.joinOpts = { playerId: opts.playerId, name, password: opts.password ?? "" };
  return sendJoin(c);
}
