import type { GameSnapshot, PlayChrome, SessionContext } from "../../platform/play";
import { playUrl } from "../../../shared/multiplayer";
import { PRESETS, TILE_COLORS, isWon, type PresetId } from "./engine";
import { chromaEn, chromaZh, type ChromaDict } from "./i18n";
import { menuActions } from "./progress";
import { scoreRecordsPane } from "../local-scores";
import { formatRun } from "./scores";
import type { ChromaPlayState } from "./play-state";

const CHROME_PLAY = TILE_COLORS[0] ?? "#e53935";
const CHROME_REST = TILE_COLORS[1] ?? "#1e88e5";

export function dict(locale: SessionContext["locale"]): ChromaDict {
  return locale === "zh" ? chromaZh : chromaEn;
}

export function chromaChrome(steps: number, won: boolean, resetKey: number): PlayChrome {
  return {
    resetKey,
    left: { color: CHROME_PLAY, value: String(steps) },
    right: { color: CHROME_REST },
    active: won ? "both" : "left",
  };
}

function presetTitle(ch: ChromaDict, id: PresetId): string {
  const p = PRESETS[id];
  const name = id === "easy" ? ch.easy : id === "normal" ? ch.normal : ch.hard;
  return `${name} · ${p.size}×${p.size} · ${p.squareSide}×${p.squareSide}`;
}

function records(s: ChromaPlayState, ch: ChromaDict): GameSnapshot["records"] {
  return scoreRecordsPane(s.scores, {
    title: ch.historyTitle,
    bestLabel: ch.bestLabel,
    recentLabel: ch.recentLabel,
    format: (run) => formatRun(run, ch),
  });
}

function roomSnapshot(s: ChromaPlayState, ch: ChromaDict): GameSnapshot {
  const pub = s.pub;
  const solver = s.roomPlayers.find((p) => p.seat === "player");
  const won =
    pub?.won === true ||
    s.roomPhase === "over" ||
    (s.puzzle != null && isWon(s.puzzle));
  const status = s.roomClosed
    ? ch.roomClosed
    : s.roomError
      ? s.roomError
      : !s.you
        ? ch.roomConnecting
        : won && pub
          ? ch.roomSolved(pub.steps)
          : s.you.seat === "player"
            ? ch.roomYouSolve
            : solver
              ? ch.roomWatching(solver.name)
              : ch.roomWaiting;
  const live = s.roomPhase === "playing" || s.roomPhase === "over";
  const preset = pub?.config ? presetTitle(ch, pub.config.preset) : presetTitle(ch, s.preset);
  const chrome = live ? chromaChrome(pub?.steps ?? s.puzzle?.steps ?? 0, won, s.matchEpoch) : undefined;
  return {
    phase: live ? "play" : "menu",
    title: live ? undefined : ch.roomTitle,
    hint: live ? undefined : status,
    chrome,
    status: live
      ? won
        ? ch.roomSolved(pub?.steps ?? s.puzzle?.steps ?? 0)
        : s.you?.seat === "spectator"
          ? ch.roomSpectatorHint
          : undefined
      : status,
    actions: [{ id: "leave-room", label: ch.roomBack, kind: "ghost" as const }],
    room: {
      title: ch.roomTitle,
      status,
      code: s.roomCode,
      shareUrl: playUrl(s.ctx.origin, s.roomCode) ?? undefined,
      shareLabel: ch.copyLink,
      copiedLabel: ch.linkCopied,
      rules: {
        title: ch.rulesTitle,
        frozen: true,
        lines: [{ label: ch.difficulty, value: preset }],
      },
      roster: {
        youId: s.you?.playerId,
        players: s.roomPlayers,
        claimable: s.roomPhase === "lobby",
        seats: [{ id: "player", label: ch.seatPlayer, claimLabel: ch.roomClaim }],
      },
    },
  };
}

export function snapshot(s: ChromaPlayState): GameSnapshot {
  const ch = dict(s.ctx.locale);
  if (s.roomCode) return roomSnapshot(s, ch);

  if (s.phase === "menu") {
    const p = PRESETS[s.preset];
    return {
      phase: "menu",
      title: ch.setupTitle,
      hint: `${ch.setupHint} ${ch.presetBlurb(p.size, p.colorCount, p.squareSide)}`,
      params: {
        fields: [
          {
            id: "preset",
            label: ch.difficulty,
            type: "select",
            value: s.preset,
            options: (["easy", "normal", "hard"] as PresetId[]).map((id) => ({
              value: id,
              label: presetTitle(ch, id),
            })),
          },
        ],
      },
      actions: menuActions(ch),
      records: records(s, ch),
    };
  }

  const puzzle = s.puzzle;
  const won = puzzle ? isWon(puzzle) : false;
  return {
    phase: "play",
    chrome: chromaChrome(puzzle?.steps ?? 0, won, s.matchEpoch),
    status: won && puzzle ? ch.winMessage(puzzle.steps) : undefined,
    actions: [
      {
        id: "reshuffle",
        label: ch.reshuffle,
        kind: "ghost",
        disabled: Boolean(s.dialog),
        confirm: {
          title: ch.confirmReshuffleTitle,
          body: ch.confirmReshuffleBody,
          ok: ch.confirmOk,
          cancel: ch.confirmCancel,
        },
      },
      {
        id: "setup",
        label: ch.adjustSettings,
        kind: "ghost",
        disabled: Boolean(s.dialog),
      },
    ],
    dialog: s.dialog,
  };
}
