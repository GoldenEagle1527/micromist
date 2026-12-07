/**
 * Explosive-chess adapter facade. Config / match / observation live in adapter-*.ts.
 * Do not grow this factory; put a new reason-to-change in the matching module.
 */
import type { GameRoomAdapter, RoomHost } from "../../multiplayer/adapter";
import {
  createAdapterState,
  hydrate,
  onSetConfig,
  publicConfig,
  recycle,
  serialize,
} from "./adapter-state";
import {
  handleAct,
  handleMove,
  handleObserve,
  handleRematch,
  handleSurrender,
  tryStartGame,
} from "./adapter-match";
import { onReclaimSync, onSeatClaimed, onSeated } from "./adapter-view";

export function createExplosiveChessAdapter(host: RoomHost): GameRoomAdapter {
  const s = createAdapterState(host);

  return {
    slug: "explosive-chess",
    explicitSeating: true,

    getPublicConfig: () => publicConfig(s),
    hostSeat: () => s.config.hostColor,
    onRecycle: () => recycle(s),
    onSeated: (ws, player, info) => onSeated(s, ws, player, info),
    onReclaimSync: (ws, player) => onReclaimSync(s, ws, player),
    onSeatClaimed: (ws, player, info) => onSeatClaimed(s, ws, player, info),
    onSetConfig: (ws, session, payload) => onSetConfig(s, ws, session, payload),
    tryStartGame: () => tryStartGame(s),
    onMessage: (ws, type, payload) => {
      switch (type) {
        case "ready":
          host.send(ws, "error", {
            message: "Ready is disabled; game starts with 2 players",
          });
          return true;
        case "move":
          handleMove(s, ws, payload);
          return true;
        case "act":
          handleAct(s, ws, payload);
          return true;
        case "observe":
          handleObserve(s, ws);
          return true;
        case "surrender":
          handleSurrender(s, ws);
          return true;
        case "rematch":
          handleRematch(s, ws);
          return true;
        default:
          return false;
      }
    },
    serialize: () => serialize(s),
    hydrate: (blob) => hydrate(s, blob),
  };
}
