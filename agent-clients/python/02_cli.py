def player_id_file():
    base = os.environ.get("XDG_CONFIG_HOME") or os.path.join(os.path.expanduser("~"), ".config")
    return os.path.join(base, "micromist", "agent-player-id")


def valid_player_id(value):
    if not value or len(value) > 80:
        return False
    for ch in value:
        ok = ("a" <= ch <= "z") or ("A" <= ch <= "Z") or ("0" <= ch <= "9") or ch in "._:-"
        if not ok:
            return False
    return True


def load_or_create_player_id():
    path = player_id_file()
    try:
        with open(path, "r", encoding="utf-8") as handle:
            existing = handle.read().strip()
        if valid_player_id(existing):
            sys.stderr.write("playerId %s loaded from %s\n" % (existing, path))
            return existing
    except OSError:
        pass
    created = "agent-" + token(8)
    try:
        directory = os.path.dirname(path)
        if directory and not os.path.isdir(directory):
            os.makedirs(directory, 0o700)
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(created + "\n")
        sys.stderr.write("playerId %s stored at %s\n" % (created, path))
    except OSError as exc:
        sys.stderr.write("could not store playerId at %s: %s\n" % (path, exc))
    return created


def token(size):
    alphabet = "abcdefghijklmnopqrstuvwxyz0123456789"
    raw = os.urandom(size)
    return "".join(alphabet[b % 36] for b in raw)


def write_line(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def fail(message):
    event = "timeout" if "timeout" in message.lower() else "error"
    write_line(
        {
            "event": event,
            "ok": False,
            "error": message,
            "you": None,
            "lastOpponentMove": None,
            "legalActions": [],
            "turn": None,
            "roomCode": None,
        }
    )
    raise SystemExit(1)


def parse_config(text):
    try:
        value = json.loads(text)
    except ValueError:
        raise CliError("--config must be a JSON object")
    if not isinstance(value, dict):
        raise CliError("--config must be a JSON object")
    return value


def code_from_ws_url(value):
    path = urlparse(value).path or value
    marker = "/ws/"
    index = path.lower().find(marker)
    if index < 0:
        return {"game": "", "code": ""}
    rest = path[index + len(marker) :]
    if ":" not in rest:
        return {"game": "", "code": ""}
    game, raw = rest.split(":", 1)
    code = []
    for ch in raw:
        if ch.isalnum() and ord(ch) < 128:
            code.append(ch.lower())
        else:
            break
    slug = []
    for ch in game.lower():
        if ch.isalnum() or ch == "-":
            slug.append(ch)
        else:
            break
    return {"game": "".join(slug), "code": "".join(code)}


def short_room_code(game, code):
    raw = (code or "").strip().lower()
    if ":" in raw:
        g, c = raw.split(":", 1)
        if game and g != game:
            raise CliError("-c game does not match --game")
        return c
    return raw


def human_play_url(origin, game, code):
    if not origin or not game or not code:
        return None
    room_id = code.lower() if ":" in code else "%s:%s" % (game, code)
    return "%s/play/%s?room=%s" % (origin, game, room_id)


def ws_url_from_origin(origin, game, code):
    parsed = urlparse(origin)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise CliError("--origin must be an http(s) URL")
    proto = "wss" if parsed.scheme == "https" else "ws"
    return "%s://%s/ws/%s:%s" % (proto, parsed.netloc, game, code)


def http_origin_from(args):
    if args.origin:
        parsed = urlparse(args.origin)
        return "%s://%s" % (parsed.scheme, parsed.netloc)
    parsed = urlparse(args.url)
    proto = "https" if parsed.scheme == "wss" else "http"
    return "%s://%s" % (proto, parsed.netloc)


class Args(object):
    def __init__(self):
        self.help = False
        self.verbose = False
        self.origin = ""
        self.url = ""
        self.player_id = ""
        self.name = "Agent"
        self.config = None
        self.timeout = None
        self.command = ""
        self.code = ""
        self.seat = ""
        self.game = ""
        self.port = DEFAULT_PORT
        self.player_id_from_flag = False
        self.budget = None


def parse_args(argv):
    args = Args()
    i = 1
    while i < len(argv):
        flag = argv[i]

        def take():
            nonlocal i
            if i + 1 >= len(argv) or argv[i + 1].startswith("-"):
                raise CliError("missing value for %s" % flag)
            i += 1
            return argv[i]

        if flag in ("--help", "-h"):
            args.help = True
        elif flag == "--verbose":
            args.verbose = True
        elif flag == "--origin":
            args.origin = take()
        elif flag == "--url":
            args.url = take()
        elif flag == "--player-id":
            args.player_id = take()
            args.player_id_from_flag = True
        elif flag == "--seat":
            args.seat = take().strip().lower()
        elif flag == "--name":
            args.name = take()
        elif flag == "--config":
            args.config = parse_config(take())
        elif flag == "--timeout":
            try:
                args.timeout = float(take())
            except ValueError:
                raise CliError("--timeout must be a non-negative number of seconds")
        elif flag in ("-c", "--code"):
            args.code = take().strip().lower()
        elif flag == "--game":
            args.game = take().strip().lower()
        elif flag == "--port":
            try:
                args.port = int(take())
            except ValueError:
                raise CliError("--port must be an integer 1-65535")
        elif flag in ("create_room", "join_room", "claim_seat"):
            if args.command:
                raise CliError("only one of create_room, join_room, or claim_seat")
            args.command = flag
        else:
            raise CliError("unknown argument %s" % flag)
        i += 1
    return args


def known_game(slug):
    return slug in ("explosive-chess", "gomoku", "chroma-slide")


def valid_seat(seat):
    return seat in ("red", "blue", "player")


def normalize(args):
    if args.timeout is not None and (args.timeout < 0 or args.timeout != args.timeout):
        raise CliError("--timeout must be a non-negative number of seconds")
    if not isinstance(args.port, int) or args.port < 1 or args.port > 65535:
        raise CliError("--port must be an integer 1-65535")
    if args.seat and not valid_seat(args.seat):
        raise CliError("--seat must be red, blue, or player")
    if not args.origin and not args.url:
        raise CliError("missing --origin or --url")
    if args.timeout is None or args.timeout == 0:
        args.budget = None
    else:
        args.budget = min(args.timeout, 3600)
    if not args.player_id.strip():
        if args.player_id_from_flag:
            raise CliError("--player-id must not be empty")
        args.player_id = load_or_create_player_id()
    args.player_id = args.player_id.strip()
    if not valid_player_id(args.player_id):
        raise CliError("--player-id must be 1-80 characters of letters, digits, dot, underscore, colon, or dash")
    if args.command:
        prepare_room(args)


def prepare_room(args):
    if args.command == "claim_seat" and not args.seat:
        raise CliError("claim_seat requires --seat")
    if args.url:
        parsed = code_from_ws_url(args.url)
        if parsed["game"] and not args.game:
            args.game = parsed["game"]
    if not args.game:
        raise CliError("missing --game")
    if not known_game(args.game):
        raise CliError("unknown --game")
    if args.code:
        args.code = short_room_code(args.game, args.code)
    if args.url:
        parsed = code_from_ws_url(args.url)
        if parsed["code"] and not args.code:
            args.code = parsed["code"]
        if args.game and parsed["game"] and args.game != parsed["game"]:
            raise CliError("--game does not match the game in --url")
        if args.code and parsed["code"] and args.code != parsed["code"]:
            raise CliError("-c does not match the room code in --url")
    if args.command == "create_room" and not args.code and not args.url:
        args.code = token(6)
    if not args.code:
        raise CliError("%s requires -c CODE" % (args.command or "session"))
    if not _room_code(args.code):
        raise CliError("room code must be [a-z0-9]")
    if not args.url:
        args.url = ws_url_from_origin(args.origin, args.game, args.code)


def _room_code(code):
    if not code:
        return False
    for ch in code:
        if not (("a" <= ch <= "z") or ("0" <= ch <= "9")):
            return False
    return True


def retriable(exc):
    text = str(exc).lower()
    for token_ in ("timeout", "websocket", "connect", "closed", "refused"):
        if token_ in text:
            return True
    return False


def connect_and_join(args):
    timeout = args.budget if args.budget else 20
    last = None
    for attempt in (1, 2, 3, 4):
        client = WsClient(args.url, timeout)
        try:
            client.connect()
            client.send_msg(
                "join",
                {
                    "playerId": args.player_id,
                    "name": args.name,
                    "kind": "agent",
                    "game": args.game,
                },
            )
            deadline = time.monotonic() + timeout
            joined = client.wait_for(lambda msg: msg.get("type") in ("joined", "error"), deadline)
            if joined.get("type") == "error":
                payload = joined.get("payload") if isinstance(joined.get("payload"), dict) else {}
                raise CliError(str(payload.get("message") or "join failed"))
            client.drain_available()
            return client, joined
        except Exception as exc:
            last = exc
            client.close()
            if attempt == 4 or isinstance(exc, CliError) or not retriable(exc):
                break
            sys.stderr.write("join attempt %s failed: %s; retrying\n" % (attempt, exc))
            time.sleep(0.25 * attempt)
    if isinstance(last, Exception):
        raise last
    raise TransportError("join failed")


def can_configure(you, phase):
    if not isinstance(you, dict):
        return False
    if phase and phase != "lobby":
        return False
    if you.get("canConfig") is False:
        return False
    if you.get("canConfig") is True:
        return True
    return you.get("role") == "host"


def config_blocked_reason(you, phase):
    if phase and phase != "lobby":
        return "config locked; room is not a lobby"
    return "not the config host; ignoring --config"


def maybe_config(client, joined, config):
    if not config:
        return
    payload = joined.get("payload") if isinstance(joined.get("payload"), dict) else {}
    you = payload.get("you") if isinstance(payload.get("you"), dict) else {}
    phase = payload.get("phase")
    if not can_configure(you, phase):
        raise CliError(config_blocked_reason(you, phase))
    client.queue = [msg for msg in client.queue if msg.get("type") != "room"]
    client.send_msg("set_config", config)
    deadline = time.monotonic() + 15
    msg = client.wait_for(lambda item: item.get("type") in ("room", "error"), deadline)
    if msg.get("type") == "error":
        body = msg.get("payload") if isinstance(msg.get("payload"), dict) else {}
        raise CliError(str(body.get("message") or "set_config failed"))

