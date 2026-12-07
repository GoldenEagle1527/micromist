import type { GameSnapshot, ParamField, PlayChrome, SessionContext, ShellAction } from "../../platform/play";
import { isOver, type GameState } from "./engine";
import { gomokuEn, gomokuZh, type GomokuDict } from "./i18n";
import { shareUrl } from "./online";
import { loadUnfinishedProgress } from "./play-match";
import { isRoomCode, occupant, seatToPlayer, type GomokuPlayState } from "./play-state";

const CHROME_BLACK = "#2b2b30";
const CHROME_WHITE = "#f3ead8";

export function dict(locale: SessionContext["locale"]): GomokuDict {
  return locale === "zh" ? gomokuZh : gomokuEn;
}

function gomokuChrome(state: GameState | null, resetKey: number): PlayChrome {
  const series = state?.rules === "series";
  let active: PlayChrome["active"] = "none";
  if (state) {
    if (state.winner === 1) active = "left";
    else if (state.winner === 2) active = "right";
    else if (state.winner === 3) active = "both";
    else active = state.turn === 1 ? "left" : "right";
  }
  return {
    resetKey,
    left: {
      color: CHROME_BLACK,
      value: series && state ? String(state.captures[0]) : undefined,
    },
    right: {
      color: CHROME_WHITE,
      value: series && state ? String(state.captures[1]) : undefined,
    },
    active,
  };
}

export function snapshot(s: GomokuPlayState): GameSnapshot {
  const g = dict(s.ctx.locale);
  if (s.roomCode) return roomSnapshot(s, g);
  if (s.phase === "menu") return menuSnapshot(s, g);
  return playSnapshot(s, g);
}

function menuSnapshot(s: GomokuPlayState, g: GomokuDict): GameSnapshot {
  const fields: ParamField[] = [
    {
      id: "mode",
      label: g.mode,
      type: "select",
      value: s.settings.opponent,
      options: [
        { value: "ai", label: g.vsAi },
        { value: "local", label: g.hotseat },
        { value: "online", label: g.online },
      ],
    },
  ];
  if (s.settings.opponent === "ai") {
    fields.push(
      {
        id: "difficulty",
        label: g.difficulty,
        type: "select",
        value: s.settings.difficulty,
        options: [
          { value: "easy", label: g.easy },
          { value: "normal", label: g.normal },
          { value: "hard", label: g.hard },
        ],
      },
      {
        id: "humanColor",
        label: g.yourColor,
        type: "select",
        value: String(s.settings.humanColor),
        options: [
          { value: "1", label: g.playBlack },
          { value: "2", label: g.playWhite },
        ],
      },
    );
  }
  fields.push({
    id: "rules",
    label: g.rules,
    type: "select",
    value: s.settings.rules,
    options: [
      { value: "classic", label: g.rulesClassic },
      { value: "series", label: g.rulesSeries },
    ],
  });
  if (s.settings.rules === "series") {
    fields.push({
      id: "capturesToWin",
      label: g.capturesToWin,
      type: "number",
      value: s.settings.capturesToWin,
      min: 1,
      max: 9,
    });
  }
  const online = s.settings.opponent === "online";
  if (online) {
    fields.push({
      id: "joinCode",
      label: g.joinCode,
      type: "text",
      value: s.joinCode,
    });
  }
  return {
    phase: "menu",
    title: g.setupTitle,
    hint: online
      ? g.onlineSetupHint
      : s.settings.rules === "series"
        ? g.seriesHint
        : g.setupHint,
    status: s.joinError || undefined,
    params: { fields },
    actions: online ? onlineMenuActions(s, g) : localMenuActions(g),
  };
}

function onlineMenuActions(s: GomokuPlayState, g: GomokuDict): ShellAction[] {
  return [
    { id: "create-room", label: g.createRoom, kind: "primary" },
    {
      id: "join-room",
      label: g.joinRoom,
      kind: "ghost",
      disabled: !isRoomCode(s.joinCode),
    },
  ];
}

function localMenuActions(g: GomokuDict): ShellAction[] {
  const saved = loadUnfinishedProgress();
  if (!saved) return [{ id: "start", label: g.start, kind: "primary" }];
  return [
    {
      id: "new-game",
      label: g.newGame,
      kind: "ghost",
      confirm: {
        title: g.confirmNewTitle,
        body: g.confirmNewBody,
        ok: g.confirmOk,
        cancel: g.confirmCancel,
      },
    },
    { id: "resume", label: g.continueGame, kind: "primary" },
  ];
}

function playSnapshot(s: GomokuPlayState, g: GomokuDict): GameSnapshot {
  const confirm = (title: string, body: string) => ({
    title,
    body,
    ok: g.confirmOk,
    cancel: g.confirmCancel,
  });
  const actions: ShellAction[] = [
    {
      id: "undo",
      label: g.undo,
      kind: "ghost",
      disabled: s.thinking || s.history.length === 0,
    },
    {
      id: "restart",
      label: g.restart,
      kind: "ghost",
      disabled: s.thinking,
      confirm: confirm(g.confirmRestartTitle, g.confirmRestartBody),
    },
    {
      id: "setup",
      label: g.adjustSettings,
      kind: "ghost",
      disabled: s.thinking,
    },
  ];
  return {
    phase: "play",
    chrome: gomokuChrome(s.state, s.matchEpoch),
    status: localStatus(s, g),
    actions,
  };
}

function roomSnapshot(s: GomokuPlayState, g: GomokuDict): GameSnapshot {
  const confirm = (title: string, body: string) => ({
    title,
    body,
    ok: g.confirmOk,
    cancel: g.confirmCancel,
  });
  const myColor = s.you ? seatToPlayer(s.you.seat) : null;
  const askedRematch = Boolean(
    s.you && s.players.find((p) => p.playerId === s.you?.playerId)?.rematch,
  );
  const playing = s.roomPhase === "playing" && s.state && !isOver(s.state);
  const over = s.roomPhase === "over" || (s.state != null && isOver(s.state));
  const myUndo = Boolean(s.you && s.undoFrom === s.you.playerId);
  const incomingUndo = Boolean(s.undoFrom && s.you && s.undoFrom !== s.you.playerId && myColor);
  const actions: ShellAction[] = [];
  if (playing && myColor) {
    const canUndo = s.state.moves.length > 0 && !incomingUndo;
    actions.push({
      id: "undo",
      label: myUndo ? g.undoWaiting : g.undo,
      kind: "ghost",
      disabled: !canUndo || myUndo,
      confirm:
        myUndo || !canUndo
          ? undefined
          : confirm(g.confirmUndoTitle, g.confirmUndoBody),
    });
    actions.push({ id: "surrender", label: g.resign, kind: "ghost" });
  }
  if (over && myColor) {
    actions.push({
      id: "rematch",
      label: askedRematch ? g.rematchWaiting : g.rematch,
      kind: "primary",
      disabled: askedRematch,
    });
  }
  actions.push({ id: "leave-room", label: g.leaveRoom, kind: "ghost" });
  const live = s.roomPhase === "playing" || s.roomPhase === "over";
  const chrome = live ? gomokuChrome(s.state, s.matchEpoch) : undefined;
  return {
    phase: live ? "play" : "menu",
    title: live ? undefined : g.roomCodeLabel(s.roomCode),
    hint: live ? undefined : roomStatus(s, g),
    chrome,
    status: live ? playNotice(s, g) : s.roomError || s.peerHint || undefined,
    actions,
    room: roomPane(s, g),
    dialog: incomingUndo
      ? {
          id: "undo-request",
          title: g.undoIncomingTitle,
          body: g.undoIncomingBody,
          ok: g.undoAccept,
          cancel: g.undoDecline,
          actionId: "undo-accept",
        }
      : undefined,
  };
}

function roomPane(s: GomokuPlayState, g: GomokuDict): GameSnapshot["room"] {
  const rulesValue =
    s.roomRules === "series" ? g.roomRulesSeries(s.roomCapturesToWin) : g.roomRulesClassic;
  const lobby = s.roomPhase === "lobby" || s.roomPhase === "connecting";
  return {
    title: g.roomCodeLabel(s.roomCode),
    status: [roomStatus(s, g), s.peerHint, s.roomError].filter(Boolean).join(" · ") || undefined,
    code: s.roomCode,
    shareUrl: shareUrl(s.roomCode),
    shareLabel: g.copyLink,
    copiedLabel: g.linkCopied,
    rules: {
      title: g.rules,
      frozen: true,
      lines: [{ label: g.rulesBoard, value: rulesValue }],
    },
    roster: {
      youId: s.you?.playerId,
      players: s.players,
      claimable: lobby,
      seats: [
        { id: "red", label: g.black, claimLabel: g.claimBlack },
        { id: "blue", label: g.white, claimLabel: g.claimWhite },
      ],
    },
  };
}

function localStatus(s: GomokuPlayState, g: GomokuDict): string | undefined {
  if (s.thinking || (s.scripting && s.state.turn !== s.settings.humanColor)) {
    return g.thinking;
  }
  if (s.state.pending?.kind === "remove") {
    return g.pickRemove(s.state.pending.selected.length);
  }
  if (s.state.pending?.kind === "flip") return g.pickFlip;
  if (s.state.winner === 3) return g.draw;
  if (s.state.winner === 1 || s.state.winner === 2) {
    if (s.settings.opponent === "ai") {
      return s.state.winner === s.settings.humanColor ? g.youWin : g.youLose;
    }
    return s.state.winner === 1 ? g.blackWins : g.whiteWins;
  }
  return undefined;
}

/** Notices that are not whose-turn (capsule already shows that). */
function playNotice(s: GomokuPlayState, g: GomokuDict): string | undefined {
  if (s.roomClosed) return g.roomClosed;
  if (s.roomError) return s.roomError;
  if (s.peerHint) return s.peerHint;
  if (s.you && s.undoFrom === s.you.playerId) return g.undoWaiting;
  if (s.undoFrom && s.you && s.undoFrom !== s.you.playerId) {
    const seated = seatToPlayer(s.you.seat) != null;
    if (seated) return g.undoIncomingTitle;
  }
  if (!s.state) return undefined;
  if (s.state.pending?.kind === "remove") {
    return g.pickRemove(s.state.pending.selected.length);
  }
  if (s.state.pending?.kind === "flip") return g.pickFlip;
  if (s.roomPhase === "over" || isOver(s.state)) {
    const myColor = s.you ? seatToPlayer(s.you.seat) : null;
    if (s.state.winner === 3) return g.draw;
    if (myColor && (s.state.winner === 1 || s.state.winner === 2)) {
      return s.state.winner === myColor ? g.youWin : g.youLose;
    }
    if (s.state.winner === 1 || s.state.winner === 2) {
      return s.state.winner === 1 ? g.blackWins : g.whiteWins;
    }
  }
  return undefined;
}

function roomStatus(s: GomokuPlayState, g: GomokuDict): string {
  if (s.roomClosed) return g.roomClosed;
  if (!s.you || s.roomPhase === "connecting") return g.roomConnecting;
  const black = occupant(s.players, "red");
  const white = occupant(s.players, "blue");
  const rulesBit =
    s.roomRules === "series" ? g.roomRulesSeries(s.roomCapturesToWin) : g.roomRulesClassic;
  if (s.roomPhase === "lobby") {
    if (s.you.seat === "red") {
      return `${rulesBit} ${black && !white ? g.waitingWhite : g.waitingSeats}`;
    }
    if (s.you.seat === "blue") {
      return `${rulesBit} ${white && !black ? g.waitingBlack : g.waitingSeats}`;
    }
    return `${rulesBit} ${g.waitingSeats}`;
  }
  const youBit =
    s.you.seat === "red" ? g.youAreBlack : s.you.seat === "blue" ? g.youAreWhite : g.watching;
  if (s.state && (s.roomPhase === "over" || isOver(s.state))) {
    const myColor = seatToPlayer(s.you.seat);
    if (s.state.winner === 3) return `${g.draw} ${youBit}`;
    if (myColor && (s.state.winner === 1 || s.state.winner === 2)) {
      return `${s.state.winner === myColor ? g.youWin : g.youLose} ${youBit}`;
    }
    return `${s.state.winner === 1 ? g.blackWins : g.whiteWins} ${youBit}`;
  }
  if (s.state && s.roomPhase === "playing") {
    const myColor = seatToPlayer(s.you.seat);
    if (s.state.pending?.kind === "remove") {
      return `${g.pickRemove(s.state.pending.selected.length)} ${youBit}`;
    }
    if (s.state.pending?.kind === "flip") {
      return `${g.pickFlip} ${youBit}`;
    }
    if (myColor) {
      return `${s.state.turn === myColor ? g.yourTurn : g.opponentTurn} ${youBit}`;
    }
    return `${s.state.turn === 1 ? g.turnBlack : g.turnWhite} ${youBit}`;
  }
  return `${g.waitingSeats} ${youBit}`;
}
