/**
 * Play shell facade. Session load, overlays, and views live in shell-*.ts(x).
 * Do not grow this component; put a new reason-to-change in the matching module.
 */
import { useEffect, useMemo } from "react";
import { useLocation, useSearchParams } from "react-router";
import { useLocale } from "../../i18n";
import { playFrameStyle, useSetPlayChrome } from "./play-chrome";
import { decoratedRoom, playChromeOf, sessionBlocked } from "./shell-logic";
import { useShellFeedback, useShellName } from "./shell-overlay";
import { usePlaySession } from "./shell-session";
import { ConfirmDialog, NameDialog, PlayPanel, SetupPanel } from "./shell-views";
import type { GamePlayModule, GamePreview } from "./types";
import "./game-shell.css";

type GameShellProps = {
  load: () => Promise<GamePlayModule>;
  preview: GamePreview;
};

export function GameShell({ load, preview }: GameShellProps) {
  const { locale, t } = useLocale();
  const setPlayChrome = useSetPlayChrome();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const name = useShellName();
  const roomInUrl = Boolean(searchParams.get("room"));
  const blockSession = sessionBlocked(roomInUrl, name.displayName);

  const play = usePlaySession({
    load,
    preview,
    locale,
    pathname: location.pathname,
    search: location.search,
    searchParams,
    setSearchParams: (next, opts) => {
      setSearchParams(next, { replace: opts?.replace ?? true });
    },
    blockSession,
  });

  const overlay = useShellFeedback({
    session: play.session,
    snapshot: play.snapshot,
    runSession: play.runSession,
    holdRoomAction: name.setHeldAction,
  });

  const askName = blockSession || name.heldAction != null;
  const room = decoratedRoom(play.snapshot, t);
  const playChrome = useMemo(
    () => playChromeOf(play.snapshot, room, t),
    [play.snapshot, room, t],
  );

  useEffect(() => {
    setPlayChrome(playChrome ?? null);
  }, [setPlayChrome, playChrome]);

  useEffect(() => () => setPlayChrome(null), [setPlayChrome]);

  return (
    <div
      className={play.snapshot.phase === "play" ? "game-shell game-shell-is-play" : "game-shell"}
      style={play.snapshot.phase === "play" ? playFrameStyle(playChrome) : undefined}
      data-frame-active={playChrome?.active ?? undefined}
    >
      {play.snapshot.phase === "menu" ? (
        <SetupPanel
          snapshot={play.snapshot}
          room={room}
          sharePhase={overlay.sharePhase}
          invitePhase={overlay.invitePhase}
          onBack={() => play.runSession((current) => current.back())}
          onChoose={(id) => play.runSession((current) => current.choose(id))}
          onParam={play.setParamValue}
          onRun={overlay.runAction}
          onCopyShare={overlay.copyShare}
          onClaim={overlay.claimSeat}
          onCopyInvite={overlay.copyInvite}
        />
      ) : (
        <PlayPanel session={play.session} snapshot={play.snapshot} onRun={overlay.runAction} />
      )}

      {askName ? (
        <NameDialog
          t={t}
          nameDraft={name.nameDraft}
          nameError={name.nameError}
          onDraft={name.setNameDraft}
          onCancel={() =>
            name.cancelDisplayName(blockSession, () => setSearchParams({}, { replace: true }))
          }
          onOk={() => name.saveDisplayName(play.runSession)}
        />
      ) : overlay.dialog ? (
        <ConfirmDialog
          dialog={overlay.dialog}
          onDismiss={overlay.dismissDialog}
          onConfirm={overlay.confirmPendingAction}
        />
      ) : null}
    </div>
  );
}
