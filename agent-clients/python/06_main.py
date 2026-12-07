def startup_emit(args, state, event, extra=None):
    extra = extra or {}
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


def main():
    args = parse_args(sys.argv)
    if args.help:
        sys.stdout.write(HELP)
        raise SystemExit(0)
    normalize(args)
    state = blank_state(args)
    session = Session(None, args, state)
    try:
        if args.command:
            handler = make_handler(session)
            httpd, port = bind_free(handler, args.port)
            httpd.daemon_threads = True
            session.httpd = httpd
            session.port = port
            session.base = "http://127.0.0.1:%s" % port
            session.state["listenPort"] = port
            session.state["listenBase"] = session.base
            session.attach()
            session.emit(args, session.state, "listening", {"ok": True, "port": port, "base": session.base})
            try:
                httpd.serve_forever()
            finally:
                session.stopping = True
                if session.client is not None:
                    session.client.close()
            raise SystemExit(session.exit_code)
        session.serve(announce=True)
    except SystemExit:
        raise
    except (CliError, TransportError, TimeoutError, socket.timeout, OSError) as exc:
        message = str(exc)
        event = "timeout" if "timeout" in message.lower() and "websocket closed" not in message.lower() else "error"
        extra = disconnect_extra(message)
        extra["ok"] = False
        startup_emit(args, session.state, event, extra)
        if session.client is not None:
            session.client.close()
        raise SystemExit(1)


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as exc:
        fail(str(exc))
