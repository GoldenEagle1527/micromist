def blank_state(args):
    return {
        "roomCode": args.code or None,
        "you": None,
        "turn": None,
        "legalActions": [],
        "lastOpponentMove": None,
        "board": None,
        "effects": [],
        "phase": None,
        "reclaimed": None,
        "reusedRoom": False,
        "playUrl": human_play_url(http_origin_from(args), args.game, args.code),
        "result": None,
        "moveMark": 0,
        "awaitingAck": False,
        "lastEvent": None,
        "errorText": None,
        "recoverable": False,
        "hint": None,
        "fatal": False,
    }


def you_from_seat(prev, payload):
    you = payload.get("you") if isinstance(payload.get("you"), dict) else None
    if you is not None:
        nxt = dict(you)
        if not isinstance(nxt.get("canConfig"), bool) and isinstance(payload.get("canConfig"), bool):
            nxt["canConfig"] = payload.get("canConfig")
        if nxt.get("seat") is None and payload.get("seat") is not None:
            nxt["seat"] = payload.get("seat")
        if nxt.get("role") is None and payload.get("role") is not None:
            nxt["role"] = payload.get("role")
        return nxt
    if not isinstance(prev, dict):
        return prev
    nxt = dict(prev)
    if payload.get("seat") is not None:
        nxt["seat"] = payload.get("seat")
        nxt["color"] = payload.get("seat")
    if payload.get("role") is not None:
        nxt["role"] = payload.get("role")
    if isinstance(payload.get("canConfig"), bool):
        nxt["canConfig"] = payload.get("canConfig")
    return nxt


def is_spectator(state):
    you = state.get("you")
    if not isinstance(you, dict):
        return True
    return you.get("seat") in (None, "spectator")


def state_from_joined(args, joined):
    state = blank_state(args)
    payload = joined.get("payload") if isinstance(joined.get("payload"), dict) else {}
    state["roomCode"] = payload.get("roomCode") or args.code
    you = payload.get("you") if isinstance(payload.get("you"), dict) else None
    state["you"] = you
    state["phase"] = payload.get("phase")
    state["reclaimed"] = payload.get("reclaimed") is True
    reused = payload.get("reusedRoom") is True
    if not reused and args.command == "create_room" and isinstance(you, dict) and you.get("canConfig") is False:
        reused = True
    state["reusedRoom"] = reused
    if state["roomCode"]:
        state["playUrl"] = human_play_url(http_origin_from(args), args.game, state["roomCode"])
    return state


def maybe_claim(client, args, state, emit):
    if not args.seat:
        return
    timeout = args.budget if args.budget else 15
    client.send_msg("claim_seat", {"seat": args.seat})
    deadline = time.monotonic() + timeout
    msg = client.wait_for(lambda item: item.get("type") in ("seated", "error"), deadline)
    if msg.get("type") == "error":
        body = msg.get("payload") if isinstance(msg.get("payload"), dict) else {}
        raise CliError(str(body.get("message") or "claim_seat failed"))
    payload = msg.get("payload") if isinstance(msg.get("payload"), dict) else {}
    state["you"] = you_from_seat(state.get("you"), payload)
    emit(args, state, "seated", {"ok": True})


def apply_public(state, public):
    if not isinstance(public, dict):
        return
    if "turn" in public:
        state["turn"] = public.get("turn")
    if "board" in public:
        state["board"] = public.get("board")


def _board_size(state, payload):
    board = state.get("board")
    if isinstance(board, list) and len(board) > 0:
        return len(board)
    full = payload.get("fullState") if isinstance(payload, dict) else None
    counts = full.get("counts") if isinstance(full, dict) else None
    if isinstance(counts, list) and len(counts) > 0:
        size = int(round(len(counts) ** 0.5))
        if size * size == len(counts):
            return size
    public = payload.get("publicState") if isinstance(payload, dict) else None
    pub_board = public.get("board") if isinstance(public, dict) else None
    if isinstance(pub_board, list) and len(pub_board) > 0:
        return len(pub_board)
    return 0


def _coord_from_index(index, board_size):
    if not _is_int(index) or board_size <= 0:
        return None
    if index < 0 or index >= board_size * board_size:
        return None
    return {"row": index // board_size, "col": index % board_size}


def effects_from_frames(frames, board_size):
    if not isinstance(frames, list) or board_size <= 0:
        return []
    effects = []
    for frame in frames:
        if not isinstance(frame, dict):
            continue
        exploded = _coord_from_index(frame.get("explodedCell"), board_size)
        if exploded is None:
            continue
        spread = []
        affected = frame.get("affectedCells")
        if isinstance(affected, list):
            for idx in affected:
                cell = _coord_from_index(idx, board_size)
                if cell is not None:
                    spread.append(cell)
        effects.append({"exploded": exploded, "spread": spread})
    return effects


def apply_effects(state, effects):
    if isinstance(effects, list):
        state["effects"] = effects


def observation_fields(state):
    effects = state.get("effects")
    return {
        "board": state.get("board"),
        "effects": effects if isinstance(effects, list) else [],
    }


def apply_observation(state, obs):
    if not isinstance(obs, dict):
        return
    you = obs.get("you")
    if isinstance(you, dict):
        state["you"] = you
    if isinstance(obs.get("phase"), str):
        state["phase"] = obs.get("phase")
    legal = obs.get("legalActions")
    state["legalActions"] = legal if isinstance(legal, list) else []
    apply_public(state, obs.get("publicState"))
    apply_effects(state, obs.get("effects"))


def our_apply_seq(seen, player_id, mark):
    seq = 0
    for item in seen:
        if item.get("_seq", 0) <= mark or item.get("type") != "move_applied":
            continue
        payload = item.get("payload") if isinstance(item.get("payload"), dict) else {}
        by = payload.get("by") if isinstance(payload.get("by"), dict) else {}
        if by.get("playerId") == player_id:
            seq = item.get("_seq", 0)
    return seq


def opponent_move(seen, player_id):
    found = None
    for msg in seen:
        if msg.get("type") != "move_applied":
            continue
        payload = msg.get("payload") if isinstance(msg.get("payload"), dict) else {}
        by = payload.get("by") if isinstance(payload.get("by"), dict) else {}
        if isinstance(by.get("playerId"), str) and by.get("playerId") != player_id:
            found = payload.get("action")
    return found


def disconnect_extra(message):
    text = str(message)
    if "websocket closed" in text.lower():
        return {"ok": False, "error": "websocket closed", "recoverable": True, "hint": RECONNECT_HINT}
    return {"ok": False, "error": text}


def _is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def _copy_action(action):
    if isinstance(action, dict):
        return dict(action)
    return action
