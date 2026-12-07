/**
 * Gomoku adapter facade. Config / match / observation live in adapter-*.ts.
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
  handleMove,
  handleRematch,
  handleSurrender,
  handleUndoRequest,
  handleUndoRespond,
  tryStartGame,
} from "./adapter-match";
import { onReclaimSync, onSeatClaimed, onSeated } from "./adapter-view";

export function createGomokuAdapter(host: RoomHost): GameRoomAdapter {
  const s = createAdapterState(host);

  return {
    slug: "gomoku",
    explicitSeating: true,

    getPublicConfig: () => publicConfig(s),
    hostSeat: () => "red",
    onRecycle: () => recycle(s),
    onSeated: (ws, player, info) => onSeated(s, ws, player, info),
    onReclaimSync: (ws, player) => onReclaimSync(s, ws, player),
    onSeatClaimed: () => onSeatClaimed(),
    onSetConfig: (ws, session, payload) => onSetConfig(s, ws, session, payload),
    tryStartGame: () => tryStartGame(s),
    onMessage: (ws, type, payload) => {
      switch (type) {
        case "move":
          handleMove(s, ws, payload);
          return true;
        case "surrender":
          handleSurrender(s, ws);
          return true;
        case "rematch":
          handleRematch(s, ws);
          return true;
        case "undo_request":
          handleUndoRequest(s, ws);
          return true;
        case "undo_respond":
          handleUndoRespond(s, ws, payload);
          return true;
        default:
          return false;
      }
    },
    serialize: () => serialize(s),
    hydrate: (blob) => hydrate(s, blob),
  };
}
