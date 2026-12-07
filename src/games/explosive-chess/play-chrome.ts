import type { GameSnapshot, ParamField, PlayChrome, SessionContext, ShellAction } from "../../platform/play";
import {
  COLOR_BLUE,
  COLOR_RED,
  WIN_MODE_ANNIHILATION,
  WIN_MODE_AREA,
  WIN_MODE_STEPS,
  type MoveResult,
  type PlayerColor,
  type WinMode,
} from "./engine";
import { explosiveEn, explosiveZh, type ExplosiveDict } from "./i18n";
import { formatWinReason, winModeLabel, winnerLabel, youAreLabel } from "./labels";
import { getOrCreatePlayerId } from "./online";
import { clampExplosionDelay, EXPLOSION_DELAY_MAX_MS } from "./settings";
import { isRoomCode, type ExplosivePlayState } from "./play-state";

const CHROME_RED = "#e53935";
const CHROME_BLUE = "#1e88e5";

export function dict(locale: SessionContext["locale"]): ExplosiveDict {
  return locale === "zh" ? explosiveZh : explosiveEn;
}

export function explosiveChrome(opts: {
  turn: PlayerColor;
  gameOver: boolean;
  winner: MoveResult["winner"];
  winMode: WinMode;
  counts: { red: number; blue: number };
  resetKey: number;
}): PlayChrome {
  let active: PlayChrome["active"] = opts.turn === COLOR_RED ? "left" : "right";
  if (opts.gameOver) {
    if (opts.winner === COLOR_RED) active = "left";
    else if (opts.winner === COLOR_BLUE) active = "right";
    else active = "both";
  }
  const showCells = opts.winMode === WIN_MODE_AREA;
  return {
    resetKey: opts.resetKey,
    left: { color: CHROME_RED, value: showCells ? String(opts.counts.red) : undefined },
    right: { color: CHROME_BLUE, value: showCells ? String(opts.counts.blue) : undefined },
    active,
  };
}

export function snapshot(s: ExplosivePlayState): GameSnapshot {
  const ex = dict(s.ctx.locale);
  if (s.phase === "play") return playSnapshot(s, ex);
  const online = s.settings.opponent === "online";
  const fields = paramFields(s, ex);
  return {
    phase: "menu",
    title: ex.setupTitle,
    hint: online ? ex.onlineHint : ex.setupHint,
    params: { fields },
    actions: menuActions(s, ex),
    room: online && s.onlinePhase !== "idle" ? roomPane(s, ex, true) : undefined,
  };
}

function menuActions(s: ExplosivePlayState, ex: ExplosiveDict): ShellAction[] {
  if (s.settings.opponent !== "online") {
    if (!s.pendingRestore) return [{ id: "start", label: ex.start, kind: "primary" }];
    return [
      {
        id: "new-game",
        label: ex.newGame,
        kind: "ghost",
        confirm: {
          title: ex.confirmNewTitle,
          body: ex.confirmNewBody,
          ok: ex.confirmOk,
          cancel: ex.confirmCancel,
        },
      },
      { id: "resume", label: ex.continueGame, kind: "primary" },
    ];
  }
  const actions: ShellAction[] = [];
  const busy = s.onlinePhase === "connecting" || s.onlinePhase === "reconnecting";
  if (s.onlinePhase === "idle" || busy) {
    if (s.onlinePhase !== "reconnecting") {
      actions.push({
        id: "create-room",
        label: ex.createRoom,
        kind: "primary",
        disabled: busy,
      });
    }
    actions.push({
      id: "join-room",
      label: s.onlinePhase === "reconnecting" ? ex.reconnecting : ex.joinRoom,
      kind: "ghost",
      disabled: busy || !isRoomCode(s.joinCode),
    });
  }
  if (s.onlinePhase === "lobby" || s.onlinePhase === "connecting") {
    actions.push({ id: "leave-room", label: ex.leaveRoom, kind: "ghost" });
  }
  return actions;
}

function paramFields(s: ExplosivePlayState, ex: ExplosiveDict): ParamField[] {
  const online = s.settings.opponent === "online";
  const locked = online && s.onlinePhase !== "idle";
  const cfg = s.onlineConfig;
  const boardSize = cfg?.boardSize ?? s.settings.boardSize;
  const winMode = cfg?.winMode ?? s.settings.winMode;
  const winParam = cfg?.winParam ?? s.settings.winParam;
  const explosionDelayMs = clampExplosionDelay(cfg?.explosionDelayMs ?? s.settings.explosionDelayMs);
  const fields: ParamField[] = [
    {
      id: "mode",
      label: ex.mode,
      type: "select",
      value: s.settings.opponent,
      disabled: locked,
      options: [
        { value: "ai", label: ex.vsAi },
        { value: "local", label: ex.hotseat },
        { value: "online", label: ex.online },
      ],
    },
    {
      id: "boardSize",
      label: ex.board,
      type: "select",
      value: String(boardSize),
      disabled: locked,
      options: [
        { value: "9", label: "9×9" },
        { value: "11", label: "11×11" },
        { value: "13", label: "13×13" },
      ],
    },
    {
      id: "winMode",
      label: ex.winMode,
      type: "select",
      value: winMode,
      disabled: locked,
      options: [
        { value: WIN_MODE_ANNIHILATION, label: ex.annihilation },
        { value: WIN_MODE_STEPS, label: ex.steps },
        { value: WIN_MODE_AREA, label: ex.area },
      ],
    },
    {
      id: "explosionDelayMs",
      label: ex.explosionDelay,
      type: "number",
      value: explosionDelayMs,
      min: 0,
      max: EXPLOSION_DELAY_MAX_MS,
      disabled: locked,
    },
  ];
  if (winMode !== WIN_MODE_ANNIHILATION) {
    fields.push({
      id: "winParam",
      label: winMode === WIN_MODE_STEPS ? ex.stepCount : ex.targetCells,
      type: "number",
      value: winParam,
      min: 1,
      disabled: locked,
    });
  }
  if (s.settings.opponent === "ai") {
    fields.push(
      {
        id: "difficulty",
        label: ex.aiDifficulty,
        type: "select",
        value: s.settings.difficulty,
        options: [
          { value: "easy", label: ex.easy },
          { value: "medium", label: ex.medium },
          { value: "hard", label: ex.hard },
          { value: "hell", label: ex.hell },
        ],
      },
      {
        id: "redOwner",
        label: ex.redFirst,
        type: "select",
        value: s.settings.redOwner,
        options: [
          { value: "player", label: ex.me },
          { value: "ai", label: ex.ai },
        ],
      },
    );
  }
  if (online) {
    if (s.onlinePhase === "idle" || cfg) {
      fields.push({
        id: "hostColor",
        label: ex.myColor,
        type: "select",
        value: cfg?.hostColor ?? s.settings.hostColor,
        disabled: locked,
        options: [
          { value: "red", label: ex.redFirstSeat },
          { value: "blue", label: ex.blueSecond },
        ],
      });
    }
    if (s.onlinePhase === "idle") {
      fields.push({
        id: "joinCode",
        label: ex.joinCode,
        type: "text",
        value: s.joinCode,
      });
    }
  }
  return fields;
}

function playSnapshot(s: ExplosivePlayState, ex: ExplosiveDict): GameSnapshot {
  const online = s.settings.opponent === "online";
  const actions: ShellAction[] = [{ id: "setup", label: ex.adjustSettings, kind: "ghost" }];
  if (!online) {
    actions.push({ id: "restart", label: ex.restart, kind: "ghost" });
  } else if (s.onlinePhase === "reconnecting" || s.onlinePhase === "idle") {
    actions.push({ id: "reconnect", label: ex.reconnect, kind: "primary" });
  } else if (s.onlinePhase === "playing" && s.myColor != null) {
    actions.push({ id: "surrender", label: ex.surrender, kind: "ghost" });
  } else if (s.onlinePhase === "over" && s.myColor != null) {
    actions.push({ id: "rematch", label: ex.rematch, kind: "primary" });
  }
  const status = playStatus(s, ex, online);
  const winMode = s.onlineConfig?.winMode ?? s.settings.winMode;
  return {
    phase: "play",
    chrome: explosiveChrome({
      turn: s.turn,
      gameOver: s.gameOver,
      winner: s.winner,
      winMode,
      counts: s.counts,
      resetKey: s.matchEpoch,
    }),
    status,
    actions,
    room: online && s.onlinePlayers.length > 0 ? roomPane(s, ex, false) : undefined,
  };
}

function playStatus(s: ExplosivePlayState, ex: ExplosiveDict, online: boolean): string | undefined {
  if (s.gameOver) {
    return `${winnerLabel(s.winner, ex)}${s.winReason ? ` · ${formatWinReason(s.winReason, ex)}` : ""}${
      online && s.onlineStatus ? ` · ${s.onlineStatus}` : ""
    }`;
  }
  if (online && s.onlineStatus) return s.onlineStatus;
  const turnTips = new Set([
    ex.tipClick,
    ex.tipYourTurn,
    ex.tipAiTurn,
    ex.tipOppTurn,
    ex.redToMove,
    ex.blueToMove,
    ex.youAreSpectator,
  ]);
  if (s.tip && !turnTips.has(s.tip)) return s.tip;
  return undefined;
}

function roomPane(s: ExplosivePlayState, ex: ExplosiveDict, inMenu: boolean): GameSnapshot["room"] {
  const cfg = s.onlineConfig;
  let status = s.onlineStatus || (inMenu ? ex.onlineHint : "");
  if (s.onlinePhase === "lobby" && s.onlineSeat) {
    status = `${status} ${youAreLabel(s.onlineSeat, ex)}`.trim();
  }
  if (cfg && s.onlineRole !== "host" && (s.onlinePhase === "lobby" || s.onlinePhase === "connecting")) {
    status = `${status} · ${ex.configLabel}${cfg.boardSize}×${cfg.boardSize} · ${winModeLabel(cfg.winMode, ex)}${
      cfg.winMode !== WIN_MODE_ANNIHILATION ? ` (${cfg.winParam})` : ""
    } · ${ex.explosionDelay} ${clampExplosionDelay(cfg.explosionDelayMs)} · ${ex.hostLabel} ${cfg.hostColor === "red" ? ex.colorRed : ex.colorBlue}`;
  }
  const board = cfg ? `${cfg.boardSize}×${cfg.boardSize}` : `${s.settings.boardSize}×${s.settings.boardSize}`;
  const mode = cfg ? winModeLabel(cfg.winMode, ex) : winModeLabel(s.settings.winMode, ex);
  const param =
    (cfg?.winMode ?? s.settings.winMode) !== WIN_MODE_ANNIHILATION
      ? ` (${cfg?.winParam ?? s.settings.winParam})`
      : "";
  return {
    title: ex.onlineLobby,
    status,
    code: s.roomCode && (s.onlinePhase === "lobby" || s.onlinePhase === "connecting") ? s.roomCode : undefined,
    shareUrl: s.shareLink || undefined,
    shareLabel: ex.copyLink,
    copiedLabel: ex.linkCopied,
    rules: {
      title: ex.rulesTitle,
      frozen: s.onlinePhase !== "idle",
      lines: [
        { label: ex.board, value: board },
        { label: ex.winMode, value: `${mode}${param}` },
      ],
    },
    roster: {
      youId: getOrCreatePlayerId(),
      players: s.onlinePlayers,
      claimable: s.onlinePhase === "lobby",
      seats: [
        { id: "red", label: ex.seatRed, claimLabel: ex.sitRed },
        { id: "blue", label: ex.seatBlue, claimLabel: ex.sitBlue },
      ],
    },
  };
}
