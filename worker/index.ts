import { parseRoomId } from "../shared/multiplayer";
import { handleAgentGuide } from "./agent-guide";
import { ExplosiveChessMcp } from "./explosive-chess-mcp";
import { GameRoom } from "./game-room";

export { GameRoom, ExplosiveChessMcp };

/**
 * Route WebSocket upgrades and HTTP room fallback to a Durable Object named
 * `gameSlug:code`. `/ws/<code>` or `/room/<code>` without a game prefix is rejected.
 */
function wsPathSegment(pathname: string): string | undefined {
  if (pathname === "/ws" || pathname === "/ws/") return "";
  const match = pathname.match(/^\/ws\/([^/]+)$/);
  return match ? match[1] : undefined;
}

function roomPathSegment(pathname: string): string | undefined {
  if (pathname === "/room" || pathname === "/room/") return "";
  const match = pathname.match(/^\/room\/([^/]+)$/);
  return match ? match[1] : undefined;
}

function stubForRoom(env: Env, roomId: string, request: Request, pathname: string): Promise<Response> {
  const canonical = new URL(request.url);
  canonical.pathname = `${pathname}/${encodeURIComponent(roomId)}`;
  const stub = env.GAME_ROOM.getByName(roomId);
  return stub.fetch(new Request(canonical, request));
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    // Public Agent Guide. Must run in the Worker so curl/agents get the protocol
    // body, not the SPA shell. Listed in assets.run_worker_first.
    if (url.pathname === "/agent-guide" || url.pathname.startsWith("/agent-guide/")) {
      const guide = handleAgentGuide(request);
      if (guide) return guide;
    }

    // Former explosive-chess MCP path. The session class stays exported for the
    // existing Durable Object migration, but this host does not serve MCP.
    // Keep the path on run_worker_first so the SPA shell is not returned here.
    if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
      return new Response(
        "No MCP server on this host.\nAgents use the official local client linked from /agent-guide.\n",
        {
          status: 404,
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": "no-store",
          },
        },
      );
    }

    const wsSegment = wsPathSegment(url.pathname);

    if (wsSegment !== undefined) {
      const parsed = parseRoomId(wsSegment);
      if (!parsed) {
        return Response.json(
          { error: "Room id must be game:code. Upgrade at /ws/:roomId" },
          { status: 400 },
        );
      }

      const upgrade = request.headers.get("Upgrade");
      if (!upgrade || upgrade.toLowerCase() !== "websocket") {
        return new Response("Expected Upgrade: websocket", { status: 426 });
      }
      if (request.method !== "GET") {
        return new Response("Expected GET", { status: 400 });
      }

      return stubForRoom(env, parsed.roomId, request, "/ws");
    }

    const roomSegment = roomPathSegment(url.pathname);
    if (roomSegment !== undefined) {
      const parsed = parseRoomId(roomSegment);
      if (!parsed) {
        return Response.json(
          { error: "Room id must be game:code. POST/GET /room/:roomId" },
          { status: 400 },
        );
      }
      if (request.method !== "GET" && request.method !== "POST") {
        return new Response("Expected GET or POST", { status: 405 });
      }
      return stubForRoom(env, parsed.roomId, request, "/room");
    }

    return new Response(null, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
