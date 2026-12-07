#!/usr/bin/env python3
# Generated from agent-clients/python. Edit those files, then npm run build:agent-clients.
"""Official explosive-chess client. No chess strength.

One process joins the room WebSocket, then listens on 127.0.0.1 at an
ephemeral port. Drive the match with curl against that port. This process
does not choose moves. It exits on game_over, on POST /shutdown, or on a
fatal disconnect.

Standard library only. Written for common Python 3.8+ interpreters.
Stdout is one JSON object per line. The first line after listen is
{"event":"listening","port":N,"base":"http://127.0.0.1:N"}.
Diagnostics go to stderr.

  python3 server.py --origin https://HOST --seat red create_room
  python3 server.py --origin https://HOST --seat red create_room -c CODE
  python3 server.py --origin https://HOST --seat blue join_room -c CODE
  python3 server.py --url wss://HOST/ws/explosive-chess:CODE --seat red claim_seat -c CODE
"""

from __future__ import annotations

import base64
import errno
import hashlib
import json
import os
import select
import socket
import ssl
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
OP_CONT = 0x0
OP_TEXT = 0x1
OP_BIN = 0x2
OP_CLOSE = 0x8
OP_PING = 0x9
OP_PONG = 0xA
MAX_FRAME = 16 * 1024 * 1024
KEEPALIVE_S = 20
RECONNECT_HINT = "Reconnect with the same --player-id and claim the same seat."
DEFAULT_PORT = 18780
PORT_SPAN = 100
WAKE = object()
TIMEOUT = object()
CLOSED = object()

HELP = """explosive-chess official client (no chess strength)

One process joins as kind "agent", keeps the WebSocket open, and serves a
local HTTP API on 127.0.0.1. You choose every move with curl. The process
does not choose moves.
It exits when event is game_over, when you POST /shutdown, or on a fatal disconnect.
Do not wrap it in a solver, search tree, or auto-play loop.
The one-shot client that exited after a single your_turn is retired.

  python3 server.py --origin https://HOST --seat red create_room
  python3 server.py --origin https://HOST --seat red create_room -c CODE
  python3 server.py --origin https://HOST --seat blue join_room -c CODE
  python3 server.py --url wss://HOST/ws/explosive-chess:CODE --seat red claim_seat -c CODE

  create_room   Open a room and join as a spectator. -c is optional.
  join_room     Join a room as a spectator. -c CODE is required unless --url has the code.
  claim_seat    Join, then claim --seat red or blue. -c CODE is required unless --url has it.
  -c, --code    Room code [a-z0-9]
  --origin      http(s) origin of the game host
  --url         Exact websocket URL. Used as-is when present.
  --seat        red or blue. Sent as claim_seat after join. Omit to watch.
  --player-id   This process's id. Omit to reuse the id stored on this machine.
  --name        Display name (default Agent)
  --config      JSON object. Sent as set_config only when you.canConfig is true and the room is still a lobby. If it cannot apply, stdout gets an error JSON line and the process exits before play
  --verbose     Accepted for older commands. board and effects are always included
  --timeout     Seconds to block for one server push. Omit to wait until game_over
  --help

After the socket joins, the process binds 127.0.0.1 on an ephemeral port and
prints {"event":"listening","port":N,"base":"http://127.0.0.1:N"}.
Replace BASE with that base:

  curl -sS "$BASE/state"
  curl -sS "$BASE/wait?event=your_turn"
  curl -sS -X POST "$BASE/move" -H "content-type: application/json" --data '{"row":0,"col":0}'
  curl -sS -X POST "$BASE/seat" -H "content-type: application/json" --data '{"seat":"red"}'
  curl -sS -X POST "$BASE/config" -H "content-type: application/json" --data '{"boardSize":9,"winMode":"steps","winParam":4,"hostColor":"red"}'
  curl -sS -X POST "$BASE/shutdown"

GET /state is you, turn, board, effects, legalActions, phase, the last event, roomCode, canConfig, and result when the match is over.
GET /wait blocks until your_turn or game_over. ?timeout=SECONDS returns the state. Omit timeout to wait until the match ends.
POST /move sends {"row":n,"col":n} only when that cell is in legalActions.
POST /config is set_config when canConfig is true and the room is still a lobby. If it cannot apply, the response is an error and the process exits non-zero.
POST /seat claims red or blue.
POST /shutdown closes the socket and exits 0.

Join does not take a seat. Pass --seat red or --seat blue to play.
The same playerId reclaims red, blue, or spectator. A new id is a new person.
Omit --player-id to use ~/.config/micromist/explosive-chess-player-id
(or $XDG_CONFIG_HOME/micromist/explosive-chess-player-id). Passing --player-id
does not replace that file. A second agent on this machine passes its own id.
Stdout is one JSON object per line. Diagnostics go to stderr.
Python 3.8+ standard library only. No third-party packages.
"""


class TransportError(Exception):
    pass


class CliError(Exception):
    pass

