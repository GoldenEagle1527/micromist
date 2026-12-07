import { roomIdForGame } from "../../../shared/multiplayer";
import { clearLocalProgress } from "../local-persist";
import { asRules, clampCapturesToWin, emptyState, isOver, parseState } from "./engine";
import {
  GomokuOnlineClient,
  generateRoomCode,
  getOrCreatePlayerId,
} from "./online";
import { dict } from "./play-chrome";
import { beginBoard, clearAi, emit } from "./play-match";
import {
  SLUG,
  isRoomCode,
  normalizeRoomCode,
  type GomokuPlayState,
} from "./play-state";

export function syncRoom(s: GomokuPlayState): void {
  const room = roomIdForGame(s.ctx.search.get("room") ?? "", SLUG);
  if (room && room !== s.roomCode) {
    leaveRoom(s, false);
    enterRoom(s, room);
    return;
  }
  if (!room && s.roomCode) {
    leaveRoom(s, false);
  }
  emit(s);
}

export function createRoom(s: GomokuPlayState): void {
  const code = generateRoomCode();
  s.pendingConfig = code;
  s.joinError = "";
  const next = new URLSearchParams(s.ctx.search);
  next.set("room", code);
  s.ctx.setSearch(next, { replace: true });
}

export function joinRoom(s: GomokuPlayState): void {
  const code = normalizeRoomCode(s.joinCode);
  if (!isRoomCode(code)) {
    s.joinError = dict(s.ctx.locale).needRoomCode;
    emit(s);
    return;
  }
  s.pendingConfig = null;
  s.joinError = "";
  const next = new URLSearchParams(s.ctx.search);
  next.set("room", code);
  s.ctx.setSearch(next, { replace: true });
}

export function enterRoom(s: GomokuPlayState, code: string): void {
  clearAi(s);
  clearLocalProgress(SLUG);
  s.roomCode = code;
  s.settings = { ...s.settings, opponent: "online" };
  s.phase = "menu";
  s.state = emptyState();
  s.roomPhase = "connecting";
  s.roomClosed = false;
  s.roomError = "";
  s.peerHint = "";
  s.undoFrom = null;
  s.you = null;
  s.players = [];
  s.configSentForRoom = "";
  s.roomRules = s.settings.rules;
  s.roomCapturesToWin = s.settings.capturesToWin;
  const client = new GomokuOnlineClient();
  const playerId = getOrCreatePlayerId();
  s.client = client;
  client.connect(code, {
    onOpen: () => {
      s.peerHint = "";
      client.join({ playerId });
      emit(s);
    },
    onWelcome: (payload) => {
      s.you = { playerId: payload.playerId, seat: payload.seat };
      if (s.roomPhase === "connecting") s.roomPhase = "lobby";
      if (payload.canConfig === true && s.pendingConfig === code && s.configSentForRoom !== code) {
        s.configSentForRoom = code;
        s.pendingConfig = null;
        client.setConfig({
          rules: s.settings.rules,
          capturesToWin: s.settings.capturesToWin,
        });
      }
      emit(s);
    },
    onRoom: (payload) => {
      const leavingMatch =
        payload.phase === "lobby" && (s.roomPhase === "playing" || s.roomPhase === "over");
      s.roomPhase = payload.phase;
      s.players = payload.players;
      const self = payload.players.find((p) => p.playerId === playerId);
      if (self) s.you = { playerId: self.playerId, seat: self.seat };
      const cfg = payload.config;
      if (cfg && typeof cfg === "object") {
        s.roomRules = asRules(cfg.rules);
        s.roomCapturesToWin = clampCapturesToWin(cfg.capturesToWin);
        s.undoFrom = typeof cfg.undoRequest === "string" ? cfg.undoRequest : null;
      }
      if (leavingMatch) {
        s.state = emptyState({
          rules: s.roomRules,
          capturesToWin: s.roomCapturesToWin,
        });
      }
      emit(s);
    },
    onStart: () => {
      const fresh = !s.state || isOver(s.state) || s.state.moves.length === 0;
      s.roomPhase = "playing";
      s.roomError = "";
      s.peerHint = "";
      s.undoFrom = null;
      if (fresh) {
        beginBoard(
          s,
          emptyState({
            rules: s.roomRules,
            capturesToWin: s.roomCapturesToWin,
          }),
        );
      }
      emit(s);
    },
    onState: (payload) => {
      const next = parseState(payload.publicState);
      if (next) {
        s.state = next;
        s.roomRules = next.rules;
        s.roomCapturesToWin = next.capturesToWin;
        s.phase = "play";
        s.roomError = "";
        emit(s);
      }
    },
    onGameOver: () => {
      s.roomPhase = "over";
      emit(s);
    },
    onUndoResolved: (payload) => {
      if (payload.accepted) s.peerHint = "";
      else if (payload.reason === "rejected") s.peerHint = dict(s.ctx.locale).undoRejected;
      emit(s);
    },
    onSeated: (payload) => {
      if (payload.playerId === playerId) {
        s.you = { playerId: payload.playerId, seat: payload.seat };
        emit(s);
      }
    },
    onError: (payload) => {
      s.roomError = payload.message;
      emit(s);
    },
    onPeerLeft: () => {
      s.peerHint = dict(s.ctx.locale).opponentLeft;
      emit(s);
    },
    onRoomClosed: () => {
      s.roomClosed = true;
      emit(s);
    },
    onClose: () => {
      if (s.roomClosed) return;
      s.peerHint = dict(s.ctx.locale).reconnecting;
      emit(s);
    },
  });
}

export function leaveRoom(s: GomokuPlayState, clearUrl: boolean): void {
  s.client?.close();
  s.client = null;
  s.roomCode = "";
  s.you = null;
  s.players = [];
  s.roomError = "";
  s.roomClosed = false;
  s.peerHint = "";
  s.undoFrom = null;
  s.roomPhase = "connecting";
  s.configSentForRoom = "";
  s.pendingConfig = null;
  s.phase = "menu";
  s.state = emptyState();
  s.settings = { ...s.settings, opponent: "online" };
  if (clearUrl) s.ctx.setSearch(new URLSearchParams(), { replace: true });
}
