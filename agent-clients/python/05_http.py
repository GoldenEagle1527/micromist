def bind_free(handler, start_port):
    last = start_port + PORT_SPAN
    for port in range(start_port, last):
        try:
            httpd = ThreadingHTTPServer(("127.0.0.1", port), handler)
            return httpd, port
        except OSError as exc:
            if getattr(exc, "errno", None) == errno.EADDRINUSE:
                continue
            raise
    raise OSError("no free port in %s-%s" % (start_port, last - 1))


def origin_fetch(args, pathname):
    origin = http_origin_from(args)
    req = Request(
        origin + pathname,
        headers={"Accept": "application/json, text/markdown, */*"},
    )
    try:
        with urlopen(req, timeout=20) as res:
            body = res.read()
            content_type = res.headers.get("content-type") or "text/plain; charset=utf-8"
            return res.getcode(), content_type, body
    except HTTPError as exc:
        body = exc.read() if exc.fp else b""
        content_type = exc.headers.get("content-type") if exc.headers else "text/plain; charset=utf-8"
        return exc.code, content_type or "text/plain; charset=utf-8", body
    except URLError as exc:
        raise CliError("could not fetch %s: %s" % (pathname, exc.reason))


def _json_object(text, label):
    if not text or not str(text).strip():
        raise CliError("%s must be a JSON object" % label)
    try:
        value = json.loads(text)
    except ValueError:
        raise CliError("%s must be a JSON object" % label)
    if not isinstance(value, dict):
        raise CliError("%s must be a JSON object" % label)
    return value


def _parse_timeout(raw):
    if raw is None or raw == "":
        return None
    try:
        value = float(raw)
    except ValueError:
        raise CliError("timeout must be a non-negative number of seconds")
    if value < 0 or value != value:
        raise CliError("timeout must be a non-negative number of seconds")
    return min(value, 86400)


def make_handler(session):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def setup(self):
            BaseHTTPRequestHandler.setup(self)
            try:
                self.connection.settimeout(None)
            except OSError:
                pass

        def log_message(self, fmt, *args):
            return

        def _write(self, status, obj):
            raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            self.send_response(status)
            self.send_header("content-type", "application/json; charset=utf-8")
            self.send_header("content-length", str(len(raw)))
            self.send_header("cache-control", "no-store")
            self.end_headers()
            self.wfile.write(raw)

        def _read_body(self):
            try:
                length = int(self.headers.get("Content-Length", "0") or "0")
            except ValueError:
                length = 0
            if length < 0 or length > 65536:
                raise CliError("body too large")
            if length == 0:
                return ""
            return self.rfile.read(length).decode("utf-8", "replace")

        def do_GET(self):
            self._route("GET")

        def do_POST(self):
            self._route("POST")

        def do_PUT(self):
            self._route("PUT")

        def do_DELETE(self):
            self._route("DELETE")

        def _route(self, method):
            try:
                parsed = urlparse(self.path)
                route = parsed.path
                known = route in (
                    "/state",
                    "/wait",
                    "/move",
                    "/seat",
                    "/config",
                    "/shutdown",
                    "/session",
                    "/games",
                    "/surrender",
                    "/rematch",
                ) or route.startswith("/games/")
                if not known:
                    self._write(404, {"ok": False, "error": "not found"})
                    return
                if method == "GET" and (route == "/games" or route.startswith("/games/")):
                    slug = route[len("/games/") :] if route.startswith("/games/") and route != "/games" else ""
                    path = "/agent-guide" if not slug else "/agent-guide/" + slug
                    status, content_type, raw = origin_fetch(session.args, path)
                    self.send_response(status)
                    self.send_header("content-type", content_type)
                    self.send_header("content-length", str(len(raw)))
                    self.send_header("cache-control", "no-store")
                    self.end_headers()
                    self.wfile.write(raw)
                    return
                if method == "POST" and route == "/session":
                    body = _json_object(self._read_body(), "session")
                    args = session.args
                    if isinstance(body.get("game"), str):
                        args.game = body.get("game").strip().lower()
                    if isinstance(body.get("action"), str):
                        args.command = body.get("action").strip()
                    if isinstance(body.get("code"), str):
                        args.code = body.get("code").strip().lower()
                    if isinstance(body.get("seat"), str):
                        args.seat = body.get("seat").strip().lower()
                    if isinstance(body.get("name"), str):
                        args.name = body.get("name")
                    if isinstance(body.get("config"), dict):
                        args.config = body.get("config")
                    if isinstance(body.get("url"), str):
                        args.url = body.get("url")
                    if not args.command:
                        args.command = "claim_seat" if args.seat else "create_room"
                    session.attach()
                    with session.lock:
                        self._write(200, session._body(True))
                    return
                if method == "GET" and route == "/state":
                    status, body = session.http_state()
                    self._write(status, body)
                    return
                if method == "GET" and route == "/wait":
                    query = parse_qs(parsed.query)
                    target = (query.get("event") or ["your_turn"])[0] or "your_turn"
                    timeout_raw = (query.get("timeout") or [None])[0]
                    status, body = session.http_wait(target, _parse_timeout(timeout_raw))
                    self._write(status, body)
                    return
                if method == "POST" and route == "/shutdown":
                    with session.lock:
                        body = session._body(True, event="shutdown")
                    body["event"] = "shutdown"
                    body["ok"] = True
                    self._write(200, body)
                    session._schedule_exit(0)
                    return
                if method == "POST" and route in ("/move", "/seat", "/config", "/surrender", "/rematch"):
                    if session.client is None:
                        raise CliError("no room session; POST /session first")
                    text = self._read_body()
                    if route == "/move":
                        value = _json_object(text, "move")
                        move = {}
                        if _is_int(value.get("index")) and value.get("index") >= 0:
                            move["index"] = value.get("index")
                        if _is_int(value.get("row")) and value.get("row") >= 0:
                            move["row"] = value.get("row")
                        if _is_int(value.get("col")) and value.get("col") >= 0:
                            move["col"] = value.get("col")
                        if "index" not in move and ("row" not in move or "col" not in move):
                            raise CliError("move requires row and col, or index")
                        status, body, exit_code = session.submit("move", move)
                    elif route == "/seat":
                        value = _json_object(text, "seat")
                        seat = value.get("seat")
                        seat = seat.strip().lower() if isinstance(seat, str) else ""
                        if not valid_seat(seat):
                            raise CliError("seat must be red, blue, or player")
                        status, body, exit_code = session.submit("seat", seat)
                    elif route == "/surrender":
                        status, body, exit_code = session.submit("surrender", {})
                    elif route == "/rematch":
                        status, body, exit_code = session.submit("rematch", {})
                    else:
                        status, body, exit_code = session.submit("config", _json_object(text, "config"))
                    self._write(status, body)
                    if exit_code is not None:
                        session._schedule_exit(exit_code)
                    return
                self._write(405, {"ok": False, "error": "method not allowed"})
            except CliError as exc:
                with session.lock:
                    body = session._body(False, error=str(exc))
                self._write(400, body)
            except Exception as exc:
                try:
                    self._write(500, {"ok": False, "error": str(exc)})
                except Exception:
                    pass

    return Handler
