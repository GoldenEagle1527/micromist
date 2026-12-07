class Session(object):
    def __init__(self, client, args, state):
        self.client = client
        self.args = args
        self.state = state
        self.lock = threading.RLock()
        self.cond = threading.Condition(self.lock)
        self.inbox = []
        self.pending = None
        self.stopping = False
        self.exit_scheduled = False
        self.exit_code = 0
        self.httpd = None
        self.pump_started = False
        self.port = None
        self.base = None
        self.wake_r, self.wake_w = os.pipe()
        os.set_blocking(self.wake_r, False)
        os.set_blocking(self.wake_w, False)

    def emit(self, args, state, event, extra=None):
        extra = extra or {}
        with self.lock:
            self._emit_held(args, state, event, extra)

    def _emit_held(self, args, state, event, extra):
        if event != "listening":
            state["lastEvent"] = event
            state["errorText"] = extra.get("error")
            state["recoverable"] = extra.get("recoverable") is True
            state["hint"] = extra.get("hint")
        you = state.get("you") if isinstance(state.get("you"), dict) else {}
        line = {
            "event": event,
            "ok": extra.get("ok", True) is not False,
            "you": state.get("you"),
            "lastOpponentMove": state.get("lastOpponentMove"),
            "legalActions": state.get("legalActions") or [],
            "turn": state.get("turn"),
            "roomCode": state.get("roomCode"),
        }
        if event == "joined":
            line["playerId"] = args.player_id
            line["reclaimed"] = state.get("reclaimed")
            line["reusedRoom"] = state.get("reusedRoom") is True
            line["canConfig"] = you.get("canConfig") is True
            line["playUrl"] = state.get("playUrl")
            line["phase"] = state.get("phase")
        if event == "seated":
            line["canConfig"] = you.get("canConfig") is True
        if event == "game_over":
            line["result"] = state.get("result")
        if event == "listening":
            line["port"] = extra.get("port")
            line["base"] = extra.get("base")
        if extra.get("error"):
            line["error"] = extra["error"]
        if extra.get("recoverable") is True:
            line["recoverable"] = True
        if extra.get("hint"):
            line["hint"] = extra["hint"]
        if extra.get("ok") is False:
            line["ok"] = False
        line.update(observation_fields(state))
        write_line(line)
        self.cond.notify_all()

    def _body(self, ok, error=None, event=None):
        you = self.state.get("you") if isinstance(self.state.get("you"), dict) else None
        legal = self.state.get("legalActions") or []
        body = {
            "ok": False if error else bool(ok),
            "event": event or self.state.get("lastEvent"),
            "you": dict(you) if isinstance(you, dict) else you,
            "turn": self.state.get("turn"),
            "legalActions": [_copy_action(action) for action in legal],
            "phase": self.state.get("phase"),
            "roomCode": self.state.get("roomCode"),
            "canConfig": bool(you and you.get("canConfig") is True),
            "lastOpponentMove": self.state.get("lastOpponentMove"),
            "result": self.state.get("result"),
        }
        if self.base:
            body["port"] = self.port
            body["base"] = self.base
        err = error or (None if body["ok"] else self.state.get("errorText"))
        if err:
            body["error"] = err
            body["ok"] = False
        if self.state.get("recoverable"):
            body["recoverable"] = True
        if self.state.get("hint"):
            body["hint"] = self.state.get("hint")
        body.update(observation_fields(self.state))
        return body

    def _matched(self, target):
        if self.state.get("fatal") or self.state.get("lastEvent") in ("game_over", "room_closed") or self.state.get("result") is not None:
            return True
        if target == "game_over":
            return False
        legal = self.state.get("legalActions") or []
        if target == "your_turn":
            return (
                self.state.get("lastEvent") == "your_turn"
                and not self.state.get("awaitingAck")
                and len(legal) > 0
            )
        return self.state.get("lastEvent") == target and not self.state.get("awaitingAck")

    def http_state(self):
        with self.lock:
            ok = self.state.get("lastEvent") not in ("error", "room_closed", "timeout") and not self.state.get("fatal")
            return 200, self._body(ok)

    def http_wait(self, target, timeout_s):
        deadline = None if timeout_s is None else time.monotonic() + timeout_s
        with self.cond:
            while not self._matched(target):
                if timeout_s == 0:
                    return 408, self._body(False, error="timeout", event="timeout")
                remain = None
                if deadline is not None:
                    remain = deadline - time.monotonic()
                    if remain <= 0:
                        return 408, self._body(False, error="timeout", event="timeout")
                self.cond.wait(remain)
            ok = self.state.get("lastEvent") not in ("error", "room_closed", "timeout") and not self.state.get("fatal")
            return 200, self._body(ok)

    def _wake(self):
        try:
            os.write(self.wake_w, b"\x00")
        except OSError:
            pass

    def submit(self, kind, payload):
        box = {"kind": kind, "payload": payload, "event": threading.Event(), "status": 500, "body": None, "exit_code": None}
        with self.lock:
            self.inbox.append(box)
        self._wake()
        box["event"].wait()
        return box["status"], box["body"], box["exit_code"]

    def _move_error(self, move):
        if self.state.get("result") is not None or self.state.get("lastEvent") == "game_over":
            return "game is over"
        if self.state.get("awaitingAck"):
            return "not your turn"
        for action in self.state.get("legalActions") or []:
            if not isinstance(action, dict):
                continue
            if "index" in move and action.get("index") == move.get("index"):
                return ""
            if "row" in move and "col" in move and action.get("row") == move.get("row") and action.get("col") == move.get("col"):
                return ""
        return "move is not in legalActions"

    def _finish_box(self, box, status, body, exit_code=None):
        box["status"] = status
        box["body"] = body
        box["exit_code"] = exit_code
        box["event"].set()
        if exit_code is not None:
            self._schedule_exit(exit_code)

    def _schedule_exit(self, code):
        with self.lock:
            if self.exit_scheduled:
                return
            self.exit_scheduled = True
            self.exit_code = code
            self.stopping = True

        def go():
            time.sleep(0.05)
            try:
                if self.client is not None:
                    self.client.close()
            except Exception:
                pass
            httpd = self.httpd
            if httpd is not None:
                httpd.shutdown()

        threading.Thread(target=go, daemon=True).start()

    def _start_box(self, box):
        kind = box["kind"]
        if kind == "move":
            move = box["payload"]
            with self.lock:
                reason = self._move_error(move)
                if reason:
                    self._finish_box(box, 400, self._body(False, error=reason))
                    return
                self.state["awaitingAck"] = True
            mark = self.client.high_water()
            with self.lock:
                self.state["moveMark"] = mark
            self.client.send_msg("move", move)
            with self.lock:
                self.pending = {"kind": "move", "mark": mark, "box": box}
            return
        if kind in ("surrender", "rematch"):
            mark = self.client.high_water()
            self.client.send_msg(kind, {})
            with self.lock:
                self.pending = {"kind": "move", "mark": mark, "box": box}
            return
        if kind == "seat":
            mark = self.client.high_water()
            self.client.send_msg("claim_seat", {"seat": box["payload"]})
            with self.lock:
                self.pending = {"kind": "seat", "mark": mark, "box": box}
            return
        if kind == "config":
            with self.lock:
                you = self.state.get("you") if isinstance(self.state.get("you"), dict) else {}
                phase = self.state.get("phase")
                if not can_configure(you, phase):
                    message = config_blocked_reason(you, phase)
                    self._emit_held(self.args, self.state, "error", {"ok": False, "error": message})
                    self._finish_box(box, 409, self._body(False, error=message), 1)
                    return
            mark = self.client.high_water()
            self.client.queue = [msg for msg in self.client.queue if msg.get("type") != "room" or msg.get("_seq", 0) > mark]
            self.client.send_msg("set_config", box["payload"])
            with self.lock:
                self.pending = {"kind": "config", "mark": mark, "box": box}
            return
        with self.lock:
            self._finish_box(box, 500, self._body(False, error="unknown command"))

    def _take_pending(self, kind, seq):
        pending = self.pending
        if not pending or pending["kind"] != kind or seq <= pending["mark"]:
            return None
        self.pending = None
        return pending["box"]

    def _fail_open(self, status, body, exit_code):
        pending = self.pending
        self.pending = None
        if pending:
            self._finish_box(pending["box"], status, body, exit_code)
        while self.inbox:
            self._finish_box(self.inbox.pop(0), status, body, exit_code)

    def _fill_result(self, move_msg):
        over = None
        for index, msg in enumerate(self.client.queue):
            if msg.get("type") == "game_over":
                over = self.client.queue.pop(index)
                break
        if over is None:
            try:
                over = self.client.wait_for(lambda msg: msg.get("type") == "game_over", time.monotonic() + 0.8)
            except (TimeoutError, socket.timeout, TransportError):
                over = None
        payload = over.get("payload") if isinstance(over, dict) and isinstance(over.get("payload"), dict) else {}
        from_move = move_msg.get("payload") if isinstance(move_msg.get("payload"), dict) else {}
        public = from_move.get("publicState") if isinstance(from_move.get("publicState"), dict) else {}
        full = public.get("fullState") if isinstance(public.get("fullState"), dict) else {}
        with self.lock:
            self.state["result"] = {
                "winner": payload.get("winner", full.get("winner")),
                "winnerColor": payload.get("winnerColor"),
                "winReason": payload.get("winReason", full.get("winReason")),
            }
            self.state["legalActions"] = []

    def _apply(self, msg):
        kind = msg.get("type")
        payload = msg.get("payload") if isinstance(msg.get("payload"), dict) else {}
        seq = msg.get("_seq", 0)
        if kind == "state":
            with self.lock:
                frames = payload.get("animationFrames")
                if isinstance(frames, list):
                    self.state["effects"] = effects_from_frames(frames, _board_size(self.state, payload))
            return
        if kind == "room":
            with self.lock:
                if isinstance(payload.get("phase"), str):
                    self.state["phase"] = payload.get("phase")
                box = self._take_pending("config", seq)
                if box:
                    self._finish_box(box, 200, self._body(True))
            return
        if kind == "seated":
            with self.lock:
                self.state["you"] = you_from_seat(self.state.get("you"), payload)
                self._emit_held(self.args, self.state, "seated", {"ok": True})
                box = self._take_pending("seat", seq)
                if box:
                    self._finish_box(box, 200, self._body(True))
            return
        if kind == "error":
            message = str(payload.get("message") or "error")
            with self.lock:
                box = self._take_pending("config", seq)
                if box:
                    self._emit_held(self.args, self.state, "error", {"ok": False, "error": message})
                    self._finish_box(box, 409, self._body(False, error=message), 1)
                    return
                box = self._take_pending("seat", seq)
                if box:
                    self._emit_held(self.args, self.state, "error", {"ok": False, "error": message})
                    self._finish_box(box, 409, self._body(False, error=message))
                    return
                box = self._take_pending("move", seq)
                if box:
                    self.state["awaitingAck"] = False
                    self._emit_held(self.args, self.state, "error", {"ok": False, "error": message})
                    self._finish_box(box, 400, self._body(False, error=message))
                    return
                self._emit_held(self.args, self.state, "error", {"ok": False, "error": message})
            return
        if kind == "move_applied":
            by = payload.get("by") if isinstance(payload.get("by"), dict) else {}
            player = by.get("playerId")
            ours = isinstance(player, str) and player == self.args.player_id
            if payload.get("gameOver") is True:
                self._fill_result(msg)
                with self.lock:
                    self.state["awaitingAck"] = False
                    if isinstance(player, str) and player != self.args.player_id:
                        self.state["lastOpponentMove"] = payload.get("action")
                    apply_public(self.state, payload.get("publicState"))
                    apply_effects(self.state, payload.get("effects"))
                    found = opponent_move(self.client.seen, self.args.player_id)
                    if found is not None:
                        self.state["lastOpponentMove"] = found
                    self._emit_held(self.args, self.state, "game_over", {"ok": True})
                    box = self.pending["box"] if self.pending and self.pending["kind"] == "move" else None
                    self.pending = None
                    if box:
                        self._finish_box(box, 200, self._body(True), 0)
                    else:
                        self._schedule_exit(0)
                return
            with self.lock:
                if isinstance(player, str) and player != self.args.player_id:
                    self.state["lastOpponentMove"] = payload.get("action")
                apply_public(self.state, payload.get("publicState"))
                apply_effects(self.state, payload.get("effects"))
                box = self._take_pending("move", seq) if ours else None
                if box:
                    self.state["awaitingAck"] = False
                    self.state["legalActions"] = []
                    self.state["lastEvent"] = "move_applied"
                    self.state["errorText"] = None
                    self._finish_box(box, 200, self._body(True))
                    self.cond.notify_all()
                    return
                if is_spectator(self.state):
                    action = payload.get("action")
                    if action is not None:
                        self.state["lastOpponentMove"] = action
                    self._emit_held(self.args, self.state, "watch", {"ok": True})
                    return
                if isinstance(player, str) and player != self.args.player_id:
                    self._emit_held(self.args, self.state, "opponent", {"ok": True})
            return
        if kind == "your_turn":
            with self.lock:
                if self.state.get("awaitingAck"):
                    applied = our_apply_seq(self.client.seen, self.args.player_id, self.state.get("moveMark") or 0)
                    if not (applied > 0 and seq > applied):
                        return
                self.state["awaitingAck"] = False
                apply_observation(self.state, payload.get("observation"))
                apply_public(self.state, payload.get("publicState"))
                found = opponent_move(self.client.seen, self.args.player_id)
                if found is not None:
                    self.state["lastOpponentMove"] = found
                self._emit_held(self.args, self.state, "your_turn", {"ok": True})
            return
        if kind == "game_over":
            with self.lock:
                self.state["result"] = {
                    "winner": payload.get("winner"),
                    "winnerColor": payload.get("winnerColor"),
                    "winReason": payload.get("winReason"),
                }
                self.state["legalActions"] = []
                self.state["awaitingAck"] = False
                found = opponent_move(self.client.seen, self.args.player_id)
                if found is not None:
                    self.state["lastOpponentMove"] = found
                self._emit_held(self.args, self.state, "game_over", {"ok": True})
                box = self._take_pending("move", seq)
                if box:
                    self._finish_box(box, 200, self._body(True), 0)
                else:
                    self._schedule_exit(0)
            return
        if kind == "room_closed":
            with self.lock:
                self._emit_held(self.args, self.state, "room_closed", {"ok": False, "error": "Room closed"})
                body = self._body(False, error="Room closed")
                self._fail_open(409, body, 1)
            return
        if kind == "observation":
            with self.lock:
                obs = payload.get("observation") if isinstance(payload.get("observation"), dict) else payload
                apply_observation(self.state, obs)

    def _fatal(self, exc):
        if self.exit_scheduled:
            return
        message = str(exc)
        event = "timeout" if "timeout" in message.lower() and "websocket closed" not in message.lower() else "error"
        extra = disconnect_extra(message)
        extra["ok"] = False
        with self.lock:
            self.state["fatal"] = True
            self._emit_held(self.args, self.state, event, extra)
            body = self._body(False, error=extra.get("error") or message)
            self._fail_open(500, body, 1)

    def _read_one(self):
        deadline = None if self.args.budget is None else time.monotonic() + self.args.budget
        while not self.stopping:
            self.client.drain_available()
            if self.client.queue:
                return self.client.queue.pop(0)
            if self.client.closed or self.client.sock is None:
                return CLOSED
            slice_s = KEEPALIVE_S
            if deadline is not None:
                remain = deadline - time.monotonic()
                if remain <= 0:
                    return TIMEOUT
                slice_s = min(slice_s, remain)
            try:
                readable, _, _ = select.select([self.client.sock, self.wake_r], [], [], slice_s)
            except (ValueError, OSError):
                return CLOSED
            if self.wake_r in readable:
                try:
                    os.read(self.wake_r, 65536)
                except OSError:
                    pass
                if self.client.sock not in readable:
                    return WAKE
            if self.client.sock in readable:
                continue
            if not readable:
                if deadline is not None and deadline - time.monotonic() <= 0:
                    return TIMEOUT
                try:
                    self.client.keepalive()
                except TransportError:
                    return CLOSED
        return CLOSED

    def pump(self):
        try:
            while not self.stopping:
                box = None
                with self.lock:
                    if self.pending is None and self.inbox:
                        box = self.inbox.pop(0)
                if box is not None:
                    try:
                        self._start_box(box)
                    except Exception as exc:
                        with self.lock:
                            self._finish_box(box, 400, self._body(False, error=str(exc)))
                    continue
                item = self._read_one()
                if item is WAKE:
                    continue
                if item is TIMEOUT:
                    self._fatal(TimeoutError("timeout"))
                    return
                if item is CLOSED:
                    self._fatal(TransportError("websocket closed"))
                    return
                try:
                    self._apply(item)
                except Exception as exc:
                    self._fatal(exc)
                    return
        except Exception as exc:
            self._fatal(exc)

    def attach(self):
        if self.client is not None:
            raise CliError("a room session is already open; POST /shutdown first")
        prepare_room(self.args)
        client, joined = connect_and_join(self.args)
        self.client = client
        nxt = state_from_joined(self.args, joined)
        self.state.update(nxt)
        self.emit(self.args, self.state, "joined", {"ok": True})
        maybe_config(client, joined, self.args.config)
        maybe_claim(client, self.args, self.state, self.emit)
        client.drain_available()
        if is_spectator(self.state):
            self.emit(self.args, self.state, "spectator", {"ok": True})
        self._start_pump()

    def _start_pump(self):
        if self.pump_started or self.client is None:
            return
        self.pump_started = True
        thread = threading.Thread(target=self.pump, name="micromist-ws")
        thread.daemon = True
        thread.start()

    def serve(self, announce=True):
        handler = make_handler(self)
        httpd, port = bind_free(handler, self.args.port)
        httpd.daemon_threads = True
        self.httpd = httpd
        self.port = port
        self.base = "http://127.0.0.1:%s" % self.port
        self.state["listenPort"] = self.port
        self.state["listenBase"] = self.base
        if announce:
            self.emit(self.args, self.state, "listening", {"ok": True, "port": self.port, "base": self.base})
        self._start_pump()
        try:
            httpd.serve_forever()
        finally:
            self.stopping = True
            if self.client is not None:
                self.client.close()
        raise SystemExit(self.exit_code)
