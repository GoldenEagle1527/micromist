/**
 * One explosive-chess seat on the room WebSocket.
 * Facade: tools / apply / socket / parse live in mcp-session-*.ts.
 * The MCP process (stdio, or the session Durable Object) holds this socket
 * from join until the session closes. Humans on the website stay on their own sockets.
 * row,col is accepted only when it is already in the server's legalActions.
 * This module does not search the board or choose a move.
 */
import {
  createMcpSessionState,
  restoreSeat,
  type McpSessionState,
  type SeatMemory,
  type SessionOptions,
  type ToolBody,
} from "./mcp-session-state";
import {
  closeSession,
  createRoom,
  getState,
  joinRoom,
  setConfig,
  takeTurn,
  waitForTurn,
} from "./mcp-session-tools";

export {
  ACK_TIMEOUT_MS,
  JOIN_TIMEOUT_MS,
  PING_INTERVAL_MS,
  type DialRoom,
  type RoomSocket,
  type SeatMemory,
  type SessionOptions,
  type ToolBody,
} from "./mcp-session-state";
export { bindRoomSocket, connectWebSocketUrl } from "./mcp-session-socket";
export { parseMatchConfig } from "./mcp-session-parse";

export class ExplosiveChessMcpSession {
  private readonly s: McpSessionState;

  constructor(options: SessionOptions) {
    this.s = createMcpSessionState(options);
  }

  restore(saved: SeatMemory | null): void {
    restoreSeat(this.s, saved);
  }

  heldSocket(): boolean {
    return this.s.socketOpen;
  }

  close(): void {
    closeSession(this.s);
  }

  createRoom(args: Record<string, unknown>): Promise<ToolBody> {
    return createRoom(this.s, args);
  }

  joinRoom(args: Record<string, unknown>): Promise<ToolBody> {
    return joinRoom(this.s, args);
  }

  setConfig(args: Record<string, unknown>): Promise<ToolBody> {
    return setConfig(this.s, args);
  }

  waitForTurn(timeoutMs: number): Promise<ToolBody> {
    return waitForTurn(this.s, timeoutMs);
  }

  takeTurn(row: unknown, col: unknown): Promise<ToolBody> {
    return takeTurn(this.s, row, col);
  }

  getState(): Promise<ToolBody> {
    return getState(this.s);
  }
}
