class WsClient(object):
    def __init__(self, url, timeout):
        self.url = url
        self.timeout = timeout
        self.sock = None
        self.buf = b""
        self.queue = []
        self.seen = []
        self.seq = 0
        self.closed = False
        self.frag = []
        self.frag_op = None

    def connect(self):
        parsed = urlparse(self.url)
        scheme = parsed.scheme
        host = parsed.hostname
        if scheme == "wss":
            port = parsed.port or 443
        elif scheme == "ws":
            port = parsed.port or 80
        else:
            raise TransportError("url must start with ws:// or wss://")
        if not host:
            raise TransportError("url is missing a host")
        path = parsed.path or "/"
        if parsed.query:
            path = path + "?" + parsed.query
        raw = socket.create_connection((host, port), timeout=min(self.timeout or 20, 20))
        raw.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        if scheme == "wss":
            context = ssl.create_default_context()
            raw = context.wrap_socket(raw, server_hostname=host)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        host_header = parsed.netloc or host
        request = (
            "GET %s HTTP/1.1\r\n"
            "Host: %s\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            "Sec-WebSocket-Key: %s\r\n"
            "Sec-WebSocket-Version: 13\r\n"
            "\r\n"
        ) % (path, host_header, key)
        raw.sendall(request.encode("ascii"))
        raw.settimeout(min(self.timeout or 20, 20))
        data = b""
        while b"\r\n\r\n" not in data:
            chunk = raw.recv(4096)
            if not chunk:
                raise TransportError("websocket handshake closed")
            data += chunk
            if len(data) > 65536:
                raise TransportError("websocket handshake too large")
        head, rest = data.split(b"\r\n\r\n", 1)
        status = head.split(b"\r\n", 1)[0]
        if b" 101 " not in status:
            raise TransportError("websocket upgrade failed: " + status.decode("latin1", "replace"))
        accept = None
        for line in head.split(b"\r\n")[1:]:
            if line.lower().startswith(b"sec-websocket-accept:"):
                accept = line.split(b":", 1)[1].strip().decode("ascii", "replace")
        expected = base64.b64encode(hashlib.sha1((key + GUID).encode("ascii")).digest()).decode("ascii")
        if accept != expected:
            raise TransportError("websocket accept mismatch")
        self.sock = raw
        self.buf = rest
        self._drain_buf()

    def keepalive(self):
        if self.sock is None or self.closed:
            return
        try:
            self._send_frame(OP_TEXT, b"ping")
        except TransportError:
            raise
        except OSError as exc:
            raise TransportError("websocket closed: %s" % exc)

    def close(self):
        self.closed = True
        sock = self.sock
        self.sock = None
        if sock is not None:
            try:
                sock.close()
            except OSError:
                pass

    def send_msg(self, type_, payload):
        body = json.dumps({"type": type_, "payload": payload}, separators=(",", ":")).encode("utf-8")
        self._send_frame(OP_TEXT, body)

    def _send_frame(self, opcode, payload):
        if self.sock is None:
            raise TransportError("websocket closed")
        mask = os.urandom(4)
        length = len(payload)
        header = bytearray()
        header.append(0x80 | opcode)
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(length.to_bytes(2, "big"))
        else:
            header.append(0x80 | 127)
            header.extend(length.to_bytes(8, "big"))
        masked = bytes(payload[i] ^ mask[i % 4] for i in range(length))
        self.sock.sendall(bytes(header) + mask + masked)

    def _push(self, msg):
        self.seq += 1
        msg["_seq"] = self.seq
        self.queue.append(msg)
        self.seen.append(msg)

    def high_water(self):
        self.drain_available()
        return self.seq

    def drain_available(self):
        if self.sock is None:
            return
        self.sock.setblocking(False)
        try:
            while True:
                try:
                    chunk = self.sock.recv(65536)
                except OSError as exc:
                    if _would_block(exc):
                        break
                    raise TransportError("websocket closed: " + str(exc))
                if not chunk:
                    self.closed = True
                    break
                self.buf += chunk
        finally:
            if self.sock is not None:
                self.sock.setblocking(True)
        self._drain_buf()

    def _drain_buf(self):
        while True:
            frame = self._try_pop_frame()
            if frame is None:
                return
            msg = self._consume_frame(frame[0], frame[1], frame[2])
            if msg is not None:
                self._push(msg)

    def wait_for(self, pred, deadline):
        while True:
            for index, msg in enumerate(self.queue):
                if pred(msg):
                    return self.queue.pop(index)
            if self.closed:
                raise TransportError("websocket closed")
            self._read_into_queue(deadline)

    def _read_into_queue(self, deadline):
        while True:
            frame = self._try_pop_frame()
            if frame is None:
                self._fill_some(deadline)
                continue
            msg = self._consume_frame(frame[0], frame[1], frame[2])
            if msg is not None:
                self._push(msg)
                return

    def _fill_some(self, deadline):
        if self.sock is None:
            raise TransportError("websocket closed")
        while True:
            if deadline is None:
                slice_s = KEEPALIVE_S
            else:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError("timeout")
                slice_s = min(remaining, KEEPALIVE_S)
            self.sock.settimeout(slice_s)
            try:
                chunk = self.sock.recv(65536)
            except (socket.timeout, TimeoutError):
                if deadline is not None and deadline - time.monotonic() <= 0:
                    raise TimeoutError("timeout")
                self.keepalive()
                continue
            if not chunk:
                raise TransportError("websocket closed")
            self.buf += chunk
            return

    def _try_pop_frame(self):
        buf = self.buf
        if len(buf) < 2:
            return None
        first = buf[0]
        second = buf[1]
        masked = (second & 0x80) != 0
        length = second & 0x7F
        pos = 2
        if length == 126:
            if len(buf) < pos + 2:
                return None
            length = int.from_bytes(buf[pos : pos + 2], "big")
            pos += 2
        elif length == 127:
            if len(buf) < pos + 8:
                return None
            length = int.from_bytes(buf[pos : pos + 8], "big")
            pos += 8
        if length > MAX_FRAME:
            raise TransportError("frame too large")
        mask_len = 4 if masked else 0
        end = pos + mask_len + length
        if len(buf) < end:
            return None
        payload = buf[pos + mask_len : end]
        if masked:
            mask = buf[pos : pos + 4]
            payload = bytes(payload[i] ^ mask[i % 4] for i in range(length))
        self.buf = buf[end:]
        fin = (first & 0x80) != 0
        opcode = first & 0x0F
        return fin, opcode, payload

    def _consume_frame(self, fin, opcode, payload):
        if opcode == OP_CLOSE:
            self.closed = True
            raise TransportError("websocket closed")
        if opcode == OP_PING:
            self._send_frame(OP_PONG, payload)
            return None
        if opcode == OP_PONG:
            return None
        if opcode == OP_CONT:
            if self.frag_op is None:
                raise TransportError("unexpected continuation")
            self.frag.append(payload)
        elif opcode in (OP_TEXT, OP_BIN):
            self.frag = [payload]
            self.frag_op = opcode
        else:
            return None
        if not fin:
            return None
        op = self.frag_op
        data = b"".join(self.frag)
        self.frag = []
        self.frag_op = None
        if op != OP_TEXT:
            return None
        text = data.decode("utf-8", "replace")
        if text in ("ping", "pong"):
            return None
        try:
            msg = json.loads(text)
        except ValueError:
            return None
        if not isinstance(msg, dict) or not isinstance(msg.get("type"), str):
            return None
        return msg


def _would_block(exc):
    if isinstance(exc, (BlockingIOError, InterruptedError, socket.timeout, TimeoutError)):
        return True
    if isinstance(exc, ssl.SSLWantReadError):
        return True
    err = getattr(exc, "errno", None)
    return err in (getattr(socket, "EAGAIN", 11), getattr(socket, "EWOULDBLOCK", 11))
