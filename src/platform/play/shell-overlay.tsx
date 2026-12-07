/**
 * Name gate, confirm dialog, invite/share copy — shell chrome around a session.
 */
import { useEffect, useRef, useState } from "react";
import { readUserName, writeUserName } from "../../lib/user-name";
import { copyText } from "./copy-text";
import {
  confirmDialog,
  roomActionNeedsName,
  type CopyPhase,
  type SessionCall,
} from "./shell-logic";
import type { ConfirmSpec, DialogState, GameSession, GameSnapshot } from "./types";

export function useShellName(): {
  nameDraft: string;
  nameError: boolean;
  displayName: string | null;
  heldAction: string | null;
  setNameDraft: (next: string) => void;
  setHeldAction: (next: string | null) => void;
  saveDisplayName: (runSession: (call: SessionCall) => void) => void;
  cancelDisplayName: (blockSession: boolean, clearRoom: () => void) => void;
} {
  const [nameDraft, setNameDraft] = useState("");
  const [nameError, setNameError] = useState(false);
  const [displayName, setDisplayName] = useState(() => readUserName());
  const [heldAction, setHeldAction] = useState<string | null>(null);

  const saveDisplayName = (runSession: (call: SessionCall) => void) => {
    const saved = writeUserName(nameDraft);
    if (!saved) {
      setNameError(true);
      return;
    }
    setNameError(false);
    setDisplayName(saved);
    const action = heldAction;
    setHeldAction(null);
    if (action) runSession((current) => current.dispatch({ type: "ui", id: action }));
  };

  const cancelDisplayName = (blockSession: boolean, clearRoom: () => void) => {
    setHeldAction(null);
    setNameError(false);
    if (blockSession) clearRoom();
  };

  return {
    nameDraft,
    nameError,
    displayName,
    heldAction,
    setNameDraft: (next) => {
      setNameDraft(next);
      setNameError(false);
    },
    setHeldAction,
    saveDisplayName,
    cancelDisplayName,
  };
}

export function useShellFeedback(opts: {
  session: GameSession | null;
  snapshot: GameSnapshot;
  runSession: (call: SessionCall) => void;
  holdRoomAction: (id: string) => void;
}): {
  invitePhase: CopyPhase;
  sharePhase: "idle" | "ok";
  dialog: DialogState | undefined;
  runAction: (id: string, confirm?: ConfirmSpec) => void;
  copyInvite: (text: string) => void;
  copyShare: (url: string) => void;
  claimSeat: (id: string) => void;
  dismissDialog: () => void;
  confirmPendingAction: (actionId: string) => void;
} {
  const { session, snapshot, runSession, holdRoomAction } = opts;
  const [pendingConfirm, setPendingConfirm] = useState<{ id: string; confirm: ConfirmSpec } | null>(
    null,
  );
  const [invitePhase, setInvitePhase] = useState<CopyPhase>("idle");
  const [sharePhase, setSharePhase] = useState<"idle" | "ok">("idle");
  const inviteTimer = useRef<number | null>(null);
  const shareTimer = useRef<number | null>(null);

  useEffect(() => {
    setInvitePhase("idle");
    setSharePhase("idle");
    setPendingConfirm(null);
  }, [session]);

  useEffect(
    () => () => {
      if (inviteTimer.current != null) window.clearTimeout(inviteTimer.current);
      if (shareTimer.current != null) window.clearTimeout(shareTimer.current);
    },
    [],
  );

  const runAction = (id: string, confirm?: ConfirmSpec) => {
    if (roomActionNeedsName(id) && !readUserName()) {
      holdRoomAction(id);
      return;
    }
    if (confirm) {
      setPendingConfirm({ id, confirm });
      return;
    }
    runSession((current) => current.dispatch({ type: "ui", id }));
  };

  const dialog = confirmDialog(pendingConfirm, snapshot.dialog);

  const dismissDialog = () => {
    const hadPending = pendingConfirm != null;
    setPendingConfirm(null);
    if (!hadPending && snapshot.dialog) {
      runSession((current) => current.dispatch({ type: "ui", id: "dismiss-dialog" }));
    }
  };

  useEffect(() => {
    if (!dialog) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissDialog();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // dismissDialog closes over snapshot; rebind when dialog identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialog?.id, dialog?.actionId]);

  const copyInvite = (text: string) => {
    void copyText(text).then((ok) => {
      setInvitePhase(ok ? "ok" : "fail");
      if (inviteTimer.current != null) window.clearTimeout(inviteTimer.current);
      inviteTimer.current = window.setTimeout(() => setInvitePhase("idle"), 2000);
    });
  };

  const copyShare = (url: string) => {
    void copyText(url).then((ok) => {
      if (!ok) return;
      setSharePhase("ok");
      if (shareTimer.current != null) window.clearTimeout(shareTimer.current);
      shareTimer.current = window.setTimeout(() => setSharePhase("idle"), 2000);
    });
  };

  const claimSeat = (id: string) => {
    runSession((current) => current.dispatch({ type: "claim-seat", id }));
  };

  const confirmPendingAction = (actionId: string) => {
    setPendingConfirm(null);
    runSession((current) => current.dispatch({ type: "ui", id: actionId }));
  };

  return {
    invitePhase,
    sharePhase,
    dialog,
    runAction,
    copyInvite,
    copyShare,
    claimSeat,
    dismissDialog,
    confirmPendingAction,
  };
}
