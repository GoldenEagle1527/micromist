/**
 * Chroma-slide adapter facade. Config / match / observation live in adapter-*.ts.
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
import { handleAct, handleMove, handleObserve, tryStartGame } from "./adapter-match";
import { onReclaimSync, onSeatClaimed, onSeated } from "./adapter-view";

export function createChromaSlideAdapter(host: RoomHost): GameRoomAdapter {
  const s = createAdapterState(host);

  return {
    slug: "chroma-slide",
    explicitSeating: true,
    playSeats: ["player"],

    getPublicConfig: () => publicConfig(s),
    hostSeat: () => "player",
    onRecycle: () => recycle(s),
    onSeated: (ws, player, info) => onSeated(s, ws, player, info),
    onReclaimSync: (ws, player) => onReclaimSync(s, ws, player),
    onSeatClaimed: () => onSeatClaimed(),
    onSetConfig: (ws, session, payload) => onSetConfig(s, ws, session, payload),
    tryStartGame: () => tryStartGame(s),
    onMessage: (ws, type, payload) => {
      switch (type) {
        case "ready":
          host.send(ws, "error", { message: "Ready is disabled; the puzzle starts when player sits" });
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
        default:
          return false;
      }
    },
    serialize: () => serialize(s),
    hydrate: (blob) => hydrate(s, blob),
  };
}
