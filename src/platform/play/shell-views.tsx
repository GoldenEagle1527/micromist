import { useEffect, useRef } from "react";
import type { Dict } from "../../i18n";
import { USER_NAME_MAX, userNameLength } from "../../lib/user-name";
import {
  actionClass,
  DEFAULT_EMPTY_SLOT,
  inviteButtonLabel,
  padRecentRecords,
} from "./shell-logic";
import type {
  ConfirmSpec,
  DialogState,
  GameSession,
  GameSnapshot,
  ParamField,
  RecordRow,
  RecordsPane,
  RoomPane,
  ShellAction,
} from "./types";

export function BoardHost({ session, active }: { session: GameSession; active: boolean }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active) return;
    const host = ref.current;
    if (!host) return;
    const handle = session.bindBoard(host);
    return () => handle.destroy();
  }, [session, active]);

  return <div className="game-shell-board-host" ref={ref} />;
}

export function ParamFieldView({
  field,
  onChange,
}: {
  field: ParamField;
  onChange: (id: string, value: string | number) => void;
}) {
  return (
    <label className="game-shell-param">
      <span>{field.label}</span>
      {field.type === "select" ? (
        <select
          value={field.value}
          disabled={field.disabled}
          onChange={(event) => onChange(field.id, event.target.value)}
        >
          {field.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : field.type === "number" ? (
        <input
          type="number"
          value={field.value}
          min={field.min}
          max={field.max}
          disabled={field.disabled}
          onChange={(event) => {
            const next = Number(event.target.value);
            onChange(field.id, Number.isFinite(next) ? next : field.value);
          }}
        />
      ) : (
        <input
          type="text"
          value={field.value}
          disabled={field.disabled}
          onChange={(event) => onChange(field.id, event.target.value)}
        />
      )}
    </label>
  );
}

export function ActionsRow({
  actions,
  onRun,
}: {
  actions: ShellAction[];
  onRun: (id: string, confirm?: ConfirmSpec) => void;
}) {
  if (actions.length === 0) return null;
  return (
    <div className="game-shell-actions">
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          className={actionClass(action.kind)}
          disabled={action.disabled}
          onClick={() => onRun(action.id, action.confirm)}
        >
          {action.label}
        </button>
      ))}
    </div>
  );
}

export function RoomView({
  room,
  sharePhase,
  onCopyShare,
  onClaim,
}: {
  room: RoomPane;
  sharePhase: "idle" | "ok";
  onCopyShare: (url: string) => void;
  onClaim: (id: string) => void;
}) {
  const seats = room.seats ?? [];
  return (
    <section className="game-shell-room" aria-label={room.title}>
      <h3>{room.title}</h3>
      {room.status ? <p className="hint">{room.status}</p> : null}
      {room.code ? <p className="game-shell-room-code">{room.code}</p> : null}
      {room.shareUrl ? (
        <button type="button" className="ghost" onClick={() => onCopyShare(room.shareUrl ?? "")}>
          {sharePhase === "ok" ? (room.copiedLabel ?? room.shareLabel) : room.shareLabel}
        </button>
      ) : null}
      {seats.length > 0 ? (
        <div className={`game-shell-vs${seats.length === 1 ? " is-single" : ""}`}>
          {seats.flatMap((seat, index) => {
            const card = (
              <div key={seat.id} className={`game-shell-seat-card${seat.isYou ? " is-you" : ""}`}>
                <p className="game-shell-seat-label">{seat.label}</p>
                <p className="game-shell-seat-name">
                  {seat.occupant || seat.status || seat.detail || ""}
                </p>
                {seat.status && seat.occupant ? <p className="hint">{seat.status}</p> : null}
                {seat.canClaim ? (
                  <button
                    type="button"
                    className="primary game-shell-seat-claim"
                    onClick={() => onClaim(seat.id)}
                  >
                    {seat.claimLabel || seat.detail || seat.label}
                  </button>
                ) : null}
              </div>
            );
            if (index === 1) {
              return [
                <span key="vs" className="game-shell-vs-mark" aria-hidden="true">
                  VS
                </span>,
                card,
              ];
            }
            return [card];
          })}
        </div>
      ) : null}
    </section>
  );
}

function RecordSlot({
  row,
  empty,
  markBest,
}: {
  row: RecordRow | null;
  empty: string;
  markBest: boolean;
}) {
  const filled = row != null;
  const best = markBest || row?.best === true;
  return (
    <li className={`game-shell-records-slot${best ? " is-best" : ""}${filled ? "" : " is-empty"}`}>
      {best ? (
        <span className="game-shell-records-mark" aria-hidden="true">
          ★
        </span>
      ) : null}
      {filled ? (
        <>
          {row.badge ? <span className="game-shell-badge">{row.badge}</span> : null}
          <span>{row.title}</span>
          {row.meta ? <span className="hint">{row.meta}</span> : null}
        </>
      ) : (
        <span className="hint">{empty}</span>
      )}
    </li>
  );
}

export function RecordsView({ records }: { records: RecordsPane }) {
  const empty = records.emptySlot ?? DEFAULT_EMPTY_SLOT;
  const recent = padRecentRecords(records);
  return (
    <section className="game-shell-records" aria-label={records.title}>
      <h3>{records.title}</h3>
      <div className="game-shell-records-group is-best-group">
        <p className="game-shell-records-label">{records.bestLabel}</p>
        <ol className="game-shell-records-slots">
          <RecordSlot row={records.best} empty={empty} markBest />
        </ol>
      </div>
      <div className="game-shell-records-group">
        <p className="game-shell-records-label">{records.recentLabel}</p>
        <ol className="game-shell-records-slots is-numbered">
          {recent.map((row, index) => (
            <RecordSlot
              key={row?.id ?? `empty-${index}`}
              row={row}
              empty={empty}
              markBest={row?.best === true}
            />
          ))}
        </ol>
      </div>
    </section>
  );
}

export function SetupPanel({
  snapshot,
  room,
  sharePhase,
  invitePhase,
  onBack,
  onChoose,
  onParam,
  onRun,
  onCopyShare,
  onClaim,
  onCopyInvite,
}: {
  snapshot: GameSnapshot;
  room: RoomPane | undefined;
  sharePhase: "idle" | "ok";
  invitePhase: "idle" | "ok" | "fail";
  onBack: () => void;
  onChoose: (id: string) => void;
  onParam: (id: string, value: string | number) => void;
  onRun: (id: string, confirm?: ConfirmSpec) => void;
  onCopyShare: (url: string) => void;
  onClaim: (id: string) => void;
  onCopyInvite: (text: string) => void;
}) {
  return (
    <div className="game-shell-setup">
      <div className="panel">
        {snapshot.menu?.canBack ? (
          <button type="button" className="ghost game-shell-back" onClick={onBack}>
            {snapshot.menu.backLabel ?? "←"}
          </button>
        ) : null}
        {snapshot.title ? <h2>{snapshot.title}</h2> : null}
        {snapshot.hint ? <p className="hint">{snapshot.hint}</p> : null}
        {snapshot.status ? <p className="hint">{snapshot.status}</p> : null}
        {snapshot.menu?.items && snapshot.menu.items.length > 0 ? (
          <div className="game-shell-menu">
            {snapshot.menu.items.map((item) => (
              <button
                key={item.id}
                type="button"
                className="primary"
                onClick={() => onChoose(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        ) : null}
        {!room && snapshot.params?.fields && snapshot.params.fields.length > 0 ? (
          <div className="game-shell-params">
            {snapshot.params.fields.map((field) => (
              <ParamFieldView key={field.id} field={field} onChange={onParam} />
            ))}
          </div>
        ) : null}
        <ActionsRow actions={snapshot.actions ?? []} onRun={onRun} />
        {room ? (
          <RoomView room={room} sharePhase={sharePhase} onCopyShare={onCopyShare} onClaim={onClaim} />
        ) : null}
        {snapshot.invite ? (
          <button
            type="button"
            className="ghost game-shell-invite"
            onClick={() => {
              const invite = snapshot.invite;
              if (invite) onCopyInvite(invite.text);
            }}
          >
            {inviteButtonLabel(invitePhase, snapshot.invite)}
          </button>
        ) : null}
        {snapshot.records ? <RecordsView records={snapshot.records} /> : null}
      </div>
    </div>
  );
}

export function PlayPanel({
  session,
  snapshot,
  onRun,
}: {
  session: GameSession | null;
  snapshot: GameSnapshot;
  onRun: (id: string, confirm?: ConfirmSpec) => void;
}) {
  const showBoard = snapshot.phase === "play" && Boolean(session);
  return (
    <div className="game-shell-play">
      {showBoard && session ? <BoardHost session={session} active /> : null}
      <ActionsRow actions={snapshot.actions ?? []} onRun={onRun} />
    </div>
  );
}

export function NameDialog({
  t,
  nameDraft,
  nameError,
  onDraft,
  onCancel,
  onOk,
}: {
  t: Dict;
  nameDraft: string;
  nameError: boolean;
  onDraft: (next: string) => void;
  onCancel: () => void;
  onOk: () => void;
}) {
  return (
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-shell-name-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="game-shell-name-title">{t.displayNameTitle}</h2>
        </div>
        <p className="lede modal-body">{t.displayNameBody}</p>
        <label className="game-shell-param">
          <span className="hint">
            {userNameLength(nameDraft)} / {USER_NAME_MAX}
          </span>
          <input
            type="text"
            maxLength={USER_NAME_MAX * 2}
            value={nameDraft}
            placeholder={t.displayNamePlaceholder}
            autoComplete="nickname"
            autoFocus
            onChange={(event) => onDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              onOk();
            }}
          />
        </label>
        {nameError ? <p className="hint">{t.displayNameInvalid}</p> : null}
        <div className="modal-actions">
          <button type="button" className="ghost" onClick={onCancel}>
            {t.displayNameCancel}
          </button>
          <button type="button" className="primary" onClick={onOk}>
            {t.displayNameOk}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  dialog,
  onDismiss,
  onConfirm,
}: {
  dialog: DialogState;
  onDismiss: () => void;
  onConfirm: (actionId: string) => void;
}) {
  return (
    <div className="modal-backdrop" role="presentation" onClick={onDismiss}>
      <div
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-shell-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="game-shell-dialog-title">{dialog.title}</h2>
          {dialog.cancel ? (
            <button type="button" className="icon-btn" onClick={onDismiss} aria-label={dialog.cancel}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18.3 5.71 12 12.01 5.7 5.7 4.29 7.11 10.59 13.4 4.29 19.7 5.7 21.11 12 14.82l6.3 6.29 1.41-1.41-6.29-6.3 6.29-6.29z" />
              </svg>
            </button>
          ) : null}
        </div>
        <p className="lede modal-body">{dialog.body}</p>
        <div className="modal-actions">
          {dialog.cancel ? (
            <button type="button" className="ghost" onClick={onDismiss}>
              {dialog.cancel}
            </button>
          ) : null}
          <button type="button" className="primary" onClick={() => onConfirm(dialog.actionId)}>
            {dialog.ok}
          </button>
        </div>
      </div>
    </div>
  );
}
