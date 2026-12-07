import { parseRoomId } from "../../../shared/multiplayer";
import { clearLocalProgress } from "../local-persist";
import {
  WIN_MODE_ANNIHILATION,
  createGame,
  type AnimationFrame,
  type FullState,
  type MoveResult,
} from "./engine";
import { formatWinReason, seatLabel, seatToPlayerColor, winnerLabel } from "./labels";
import {
  ExplosiveOnlineClient,
  generateRoomCode,
  getOrCreatePlayerId,
  shareUrl,
  type HostColor,
  type RoomConfig,
} from "./online";
import {
  attachBoard,
  clearMoveLock,
  destroyBoard,
  markLast,
  matchExplosionDelay,
  playFrames,
} from "./play-board";
import { dict } from "./play-chrome";
import { resetMatchHud, syncHud, updateTip } from "./play-match";
import {
  emit,
  isRoomCode,
  normalizeRoomCode,
  queryRoomId,
  type ExplosivePlayState,
} from "./play-state";
import { SOLO_PROGRESS_SLUG, saveSettings } from "./settings";

export function disconnectOnline(s: ExplosivePlayState): void {
  s.intentionalLeave = true;
  clearMoveLock(s);
  s.client?.close();
  s.client = null;
  s.configSentForRoom = null;
  s.onlinePhase = "idle";
  s.onlineStatus = "";
  s.onlinePlayers = [];
  s.onlineConfig = null;
  s.myColor = null;
  s.shareLink = "";
}

export function leaveRoom(s: ExplosivePlayState): void {
  disconnectOnline(s);
  s.ctx.setSearch(new URLSearchParams(), { replace: true });
  s.roomCode = "";
  s.shareLink = "";
  s.onlineStatus = dict(s.ctx.locale).leftRoom;
  emit(s);
}

export function createRoom(s: ExplosivePlayState): void {
  clearLocalProgress(SOLO_PROGRESS_SLUG);
  s.pendingRestore = null;
  const next = { ...s.settings, opponent: "online" as const };
  saveSettings(next);
  s.settings = next;
  const code = generateRoomCode();
  s.pendingConfig = code;
  connectToRoom(s, code);
}

export function joinRoom(s: ExplosivePlayState): void {
  const code = normalizeRoomCode(s.joinCode || s.ctx.search.get("room") || s.roomCode);
  if (!isRoomCode(code)) {
    s.onlineStatus = dict(s.ctx.locale).needShareLink;
    emit(s);
    return;
  }
  const parsed = parseRoomId(code);
  if (!parsed) {
    s.onlineStatus = dict(s.ctx.locale).needShareLink;
    emit(s);
    return;
  }
  s.pendingConfig = null;
  clearLocalProgress(SOLO_PROGRESS_SLUG);
  s.pendingRestore = null;
  s.settings = { ...s.settings, opponent: "online" };
  s.ctx.setSearch(new URLSearchParams({ room: parsed.roomId }), { replace: true });
  if (parsed.game !== "explosive-chess") return;
  connectToRoom(s, parsed.roomId);
}

export function reconnectRoom(s: ExplosivePlayState): void {
  const code = s.roomCode || queryRoomId(s) || "";
  if (code) connectToRoom(s, code, { keepPlaying: s.phase === "play" });
}

export function rematchRoom(s: ExplosivePlayState): void {
  s.client?.rematch();
  s.phase = "menu";
  destroyBoard(s);
  emit(s);
}

export function claimSeat(s: ExplosivePlayState, seat: "red" | "blue"): void {
  const sent = s.client?.claimSeat(seat);
  if (!sent) s.onlineStatus = dict(s.ctx.locale).notConnected;
  emit(s);
}

export function tryMountOnlineBoard(s: ExplosivePlayState): void {
  const pending = s.pendingOnlineStart;
  if (pending) {
    s.pendingOnlineStart = null;
    mountOnlineBoard(s, pending.config, pending.yourColor);
  } else if (s.game) {
    attachBoard(s, s.game);
  }
  const buffered = s.pendingOnlineState;
  if (s.game && s.renderer && buffered) {
    s.pendingOnlineState = null;
    void applyServerState(s, buffered.fullState, buffered.lastMove, buffered.animationFrames);
  }
  queueMicrotask(() => s.renderer?.resize());
}

export function mountOnlineBoard(
  s: ExplosivePlayState,
  config: RoomConfig,
  yourColor: HostColor | null,
): void {
  const color = yourColor ? seatToPlayerColor(yourColor) : null;
  s.myColor = color;
  if (color != null) s.playerColor = color;
  const winParam = config.winMode === WIN_MODE_ANNIHILATION ? undefined : config.winParam;
  const game = createGame({
    boardSize: config.boardSize,
    winMode: config.winMode,
    winParam,
  });
  s.ai?.destroy();
  s.ai = null;
  s.resizeCleanup?.();
  s.resizeCleanup = null;
  s.renderer?.destroy();
  s.renderer = null;
  s.game = game;
  attachBoard(s, game);
  syncHud(s, game);
  updateTip(s, game, "online");
  s.busy = false;
  s.gameOver = false;
  s.winner = null;
  s.winReason = "";
}

export async function applyServerState(
  s: ExplosivePlayState,
  fullState: FullState,
  lastMove?: { row: number; col: number },
  animationFrames?: AnimationFrame[],
): Promise<void> {
  const game = s.game;
  const renderer = s.renderer;
  if (!game || !renderer) {
    clearMoveLock(s);
    return;
  }
  game.loadFullState(fullState);
  if (lastMove) markLast(s, lastMove.row, lastMove.col);
  renderer.render();
  if (matchExplosionDelay(s) > 0 && animationFrames && animationFrames.length > 0) {
    s.busy = true;
    await playFrames(s, animationFrames, renderer);
  }
  syncHud(s, game);
  updateTip(s, game, "online");
  clearMoveLock(s);
  emit(s);
}

export function connectToRoom(s: ExplosivePlayState, code: string, opts?: { keepPlaying?: boolean }): void {
  const trimmed = code.trim().toLowerCase();
  if (!trimmed) {
    s.onlineStatus = dict(s.ctx.locale).missingCode;
    emit(s);
    return;
  }
  s.intentionalLeave = false;
  if (!opts?.keepPlaying) {
    s.client?.close();
    destroyBoard(s);
    s.phase = "menu";
    s.gameOver = false;
    s.winner = null;
    s.winReason = "";
    s.onlinePlayers = [];
  }
  s.roomCode = trimmed;
  s.shareLink = shareUrl(trimmed);
  s.onlinePhase = opts?.keepPlaying ? "reconnecting" : "connecting";
  s.onlineStatus = opts?.keepPlaying ? dict(s.ctx.locale).reconnectingStatus : dict(s.ctx.locale).connecting;
  s.ctx.setSearch(new URLSearchParams({ room: trimmed }), { replace: true });
  clearLocalProgress(SOLO_PROGRESS_SLUG);
  s.pendingRestore = null;
  saveSettings({ ...s.settings, opponent: "online" });
  s.settings = { ...s.settings, opponent: "online" };
  clearMoveLock(s);

  const client = s.client ?? new ExplosiveOnlineClient();
  s.client = client;

  const bindHandlers = (): void => {
    client.connect(trimmed, {
      onOpen: () => {
        client.join({ playerId: getOrCreatePlayerId() });
        if (s.onlinePhase === "reconnecting") {
          s.onlinePhase = s.phase === "play" ? "playing" : "lobby";
        }
        s.onlineStatus =
          opts?.keepPlaying || s.phase === "play" ? dict(s.ctx.locale).reconnected : dict(s.ctx.locale).connectedJoin;
        emit(s);
      },
      onWelcome: (payload) => {
        s.onlineSeat = payload.seat;
        s.onlineRole = payload.role;
        const color = seatToPlayerColor(payload.seat);
        s.myColor = color;
        if (color != null) s.playerColor = color;
        const ex = dict(s.ctx.locale);
        s.onlineStatus = `${ex.seatInfo}${seatLabel(payload.seat, ex)} (${payload.role})`;
        if (
          payload.canConfig === true &&
          s.pendingConfig === trimmed &&
          s.onlinePhase !== "playing" &&
          s.phase !== "play" &&
          s.configSentForRoom !== trimmed
        ) {
          s.configSentForRoom = trimmed;
          s.pendingConfig = null;
          const settings = s.settings;
          client.setConfig({
            boardSize: settings.boardSize,
            winMode: settings.winMode,
            winParam: settings.winParam,
            hostColor: settings.hostColor,
            explosionDelayMs: settings.explosionDelayMs,
          });
        }
        emit(s);
      },
      onRoom: (payload) => {
        s.onlinePlayers = payload.players;
        s.onlineConfig = payload.config;
        if (payload.phase === "lobby") {
          const leavingMatch = s.onlinePhase === "playing" || s.onlinePhase === "over";
          s.onlinePhase = "lobby";
          if (leavingMatch) resetMatchHud(s);
          if (s.phase !== "play") s.tip = dict(s.ctx.locale).tipWaitJoin;
        } else if (payload.phase === "playing") {
          s.onlinePhase = "playing";
          const peerOffline = payload.players.some(
            (p) => (p.seat === "red" || p.seat === "blue") && !p.connected && p.playerId !== getOrCreatePlayerId(),
          );
          if (peerOffline) {
            s.onlineStatus = dict(s.ctx.locale).peerOffline;
            s.tip = dict(s.ctx.locale).peerWait;
          } else {
            const vsAgent = payload.players.some(
              (p) =>
                p.kind === "agent" &&
                p.playerId !== getOrCreatePlayerId() &&
                (p.seat === "red" || p.seat === "blue"),
            );
            const progress = dict(s.ctx.locale).inProgress;
            s.onlineStatus = vsAgent ? `${progress} · ${dict(s.ctx.locale).vsAgent}` : progress;
          }
        } else if (payload.phase === "over") {
          s.onlinePhase = "over";
        }
        emit(s);
      },
      onGameStart: (payload) => {
        const newMatch =
          s.gameOver || s.onlinePhase === "over" || s.onlinePhase === "lobby" || s.game == null;
        s.onlinePhase = "playing";
        s.onlineStatus = dict(s.ctx.locale).gameStart;
        const yourColor = payload.yourColor === "red" || payload.yourColor === "blue" ? payload.yourColor : null;
        s.pendingOnlineStart = { config: payload.config, yourColor };
        if (yourColor == null) s.myColor = null;
        s.phase = "play";
        if (newMatch) {
          resetMatchHud(s);
          s.matchEpoch += 1;
        }
        clearMoveLock(s);
        emit(s);
        queueMicrotask(() => {
          tryMountOnlineBoard(s);
          emit(s);
        });
      },
      onState: (payload) => {
        if (s.phase !== "play") s.phase = "play";
        if (s.onlinePhase === "reconnecting" || s.onlinePhase === "connecting") {
          s.onlinePhase = payload.fullState.gameOver ? "over" : "playing";
        }
        if (!s.game) {
          s.pendingOnlineState = {
            fullState: payload.fullState,
            lastMove: payload.lastMove,
            animationFrames: payload.animationFrames,
          };
          clearMoveLock(s);
          queueMicrotask(() => {
            tryMountOnlineBoard(s);
            emit(s);
          });
        } else {
          void applyServerState(s, payload.fullState, payload.lastMove, payload.animationFrames);
        }
        if (payload.fullState.gameOver) s.onlinePhase = "over";
        emit(s);
      },
      onGameOver: (payload) => {
        s.onlinePhase = "over";
        s.gameOver = true;
        s.winner = payload.winner as MoveResult["winner"];
        s.winReason = payload.winReason;
        const ex = dict(s.ctx.locale);
        s.tip = `${winnerLabel(s.winner, ex)}${
          payload.winReason ? ` · ${formatWinReason(payload.winReason, ex)}` : ""
        }`;
        clearMoveLock(s);
        emit(s);
      },
      onError: (payload) => {
        s.onlineStatus = `${dict(s.ctx.locale).errorPrefix}${payload.message}`;
        clearMoveLock(s);
        emit(s);
      },
      onPeerLeft: () => {
        s.onlineStatus = dict(s.ctx.locale).peerWait;
        s.tip = dict(s.ctx.locale).peerTip;
        clearMoveLock(s);
        emit(s);
      },
      onRoomClosed: (payload) => {
        s.intentionalLeave = true;
        clearMoveLock(s);
        s.client?.close();
        s.client = null;
        s.onlinePhase = "idle";
        s.onlinePlayers = [];
        s.onlineConfig = null;
        s.myColor = null;
        s.shareLink = "";
        s.roomCode = "";
        s.ctx.setSearch(new URLSearchParams(), { replace: true });
        s.onlineStatus = payload.reason || dict(s.ctx.locale).roomRecycled;
        s.tip = dict(s.ctx.locale).roomClosedTip;
        destroyBoard(s);
        s.phase = "menu";
        s.gameOver = false;
        emit(s);
      },
      onClose: () => {
        if (s.intentionalLeave) {
          s.onlinePhase = "idle";
          s.onlineStatus = dict(s.ctx.locale).leftRoom;
          clearMoveLock(s);
          emit(s);
          return;
        }
        s.onlinePhase = "reconnecting";
        s.onlineStatus = dict(s.ctx.locale).connInterrupted;
        s.tip = dict(s.ctx.locale).connInterrupted;
        clearMoveLock(s);
        emit(s);
      },
    });
  };

  if (opts?.keepPlaying && client.currentRoomId === trimmed && client.isOpen) return;
  bindHandlers();
  emit(s);
}

export function syncRoomFromContext(s: ExplosivePlayState): void {
  const room = queryRoomId(s);
  if (room && room !== s.roomCode && s.onlinePhase === "idle") {
    s.pendingRestore = null;
    s.settings = { ...s.settings, opponent: "online" };
    connectToRoom(s, room);
    return;
  }
  emit(s);
}
