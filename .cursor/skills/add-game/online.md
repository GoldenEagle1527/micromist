# 联机模板

用户明确要分享链接房间才做。单机模板已经能玩之后再叠这一层。

约定原文：[multiplayer.mdc](../../rules/multiplayer.mdc)。

两种座位，选一种，**不要发明新座位名**：

| 类型 | `playSeats` | `hostSeat` | 开局 |
| --- | --- | --- | --- |
| 两人 | 省略（默认 red/blue） | `"red"` | 两座都有**在线**玩家 |
| 单人谜题 | `["player"]` | `"player"` | `player` 入座 |

棋色叫黑/白：座位仍是 `red`/`blue`，只在 i18n 和 `paintCell` 里显示成黑/白。

## 1. 棋规搬到 shared

1. 把 `src/games/<slug>/engine.ts` 移到 `shared/<slug>/engine.ts`（路径别 import `src/`）。
2. `src/games/<slug>/engine.ts` 改成：

```ts
export * from "../../../shared/<slug>/engine";
```

3. 需要的话在 shared 里加 `parseState` / `clone` / `legalIndexes`，adapter 和客户端共用。

## 2. adapter 模块（不要一个上帝工厂）

```
worker/games/<slug>/adapter.ts         # 门面，createFooAdapter 只组装 GameRoomAdapter
worker/games/<slug>/adapter-state.ts   # 状态袋、config、serialize / hydrate
worker/games/<slug>/adapter-match.ts   # tryStartGame、落子、认输、再来
worker/games/<slug>/adapter-view.ts    # joined / observation / your_turn
```

`register.ts` 仍从 `./adapter` 取工厂。不要抽 `BaseAdapter`。样板看 `worker/games/gomoku/`（两人）或 `worker/games/chroma-slide/`（单人谜题）。

两人回合制。单人谜题：把 `playSeats`、`hostSeat`、`tryStartGame` 的入座检查改成 `player`，去掉「Not your turn」里的对方座位。下面这段是合在一起的行为说明，落地时拆进上述文件，不要全塞进 `adapter.ts`。

```ts
import {
  SIZE,
  emptyState,
  inBounds,
  isOver,
  idx,
  parseState,
  play,
  type GameState,
} from "../../../shared/<slug>/engine";
import { isSeatedSeat, type Seat } from "../../../shared/multiplayer";
import type { GameRoomAdapter, RoomHost, RoomSocket } from "../../multiplayer/adapter";
import type { PlayerRecord } from "../../multiplayer/types";

type RoomConfig = { size: number };
type Serialized = { state: GameState | null; config: RoomConfig; configFrozen: boolean };

function seatToPlayer(seat: Seat): 1 | 2 | null {
  if (seat === "red") return 1;
  if (seat === "blue") return 2;
  return null;
}

function defaultConfig(): RoomConfig {
  return { size: 8 };
}

export function createFooAdapter(host: RoomHost): GameRoomAdapter {
  let state: GameState | null = null;
  let config: RoomConfig = defaultConfig();
  let configFrozen = false;

  const api: GameRoomAdapter = {
    slug: "<slug>",
    explicitSeating: true,

    getPublicConfig: () => ({ size: config.size }),

    hostSeat: () => "red",

    onRecycle: () => {
      state = null;
      config = defaultConfig();
      configFrozen = false;
    },

    onSeated: (ws, player, info) => {
      const reusedRoom =
        info.reclaimed ||
        configFrozen ||
        host.phase !== "lobby" ||
        state != null ||
        [...host.players.values()].some((p) => p.playerId !== player.playerId);
      host.send(ws, "joined", {
        game: host.gameSlug,
        roomCode: host.roomCode,
        roomId: `${host.gameSlug}:${host.roomCode}`,
        phase: host.phase,
        reclaimed: info.reclaimed,
        reusedRoom,
        you: youFrom(player),
      });
    },

    onReclaimSync: (ws, player) => {
      if (!state) return;
      host.send(ws, "state", { publicState: state });
      if (host.phase === "over" || isOver(state)) {
        host.send(ws, "game_over", { winner: state.winner });
        return;
      }
      const color = seatToPlayer(player.seat);
      if (color != null && state.turn === color) {
        host.send(ws, "your_turn", { publicState: state });
      }
    },

    onSeatClaimed: () => {},

    onSetConfig: (ws, _session, payload) => {
      if (configFrozen || host.phase !== "lobby" || state) {
        host.send(ws, "error", { message: "Config locked after room create" });
        return true;
      }
      // 从 payload 填 config；非法就 error 并 return true
      void payload;
      configFrozen = true;
      host.broadcastRoom();
      void host.persist();
      return true;
    },

    tryStartGame: () => {
      if (host.phase !== "lobby") return;
      const seated = host.seatedPlayers({ connectedOnly: true });
      const red = seated.find((p) => p.seat === "red");
      const blue = seated.find((p) => p.seat === "blue");
      if (!red || !blue) return;
      configFrozen = true;
      state = emptyState(config.size);
      host.setPhase("playing");
      for (const p of seated) {
        p.ready = false;
        p.rematch = false;
      }
      host.broadcast("start", { phase: "playing", config: api.getPublicConfig() });
      host.broadcast("state", { publicState: state });
      pushYourTurn();
      host.broadcastRoom();
      void host.persist();
    },

    onMessage: (ws, type, payload) => {
      switch (type) {
        case "move":
          handleMove(ws, payload);
          return true;
        case "surrender":
          handleSurrender(ws);
          return true;
        case "rematch":
          handleRematch(ws);
          return true;
        default:
          return false;
      }
    },

    serialize: (): Serialized => ({ state, config, configFrozen }),

    hydrate: (blob: unknown) => {
      state = null;
      config = defaultConfig();
      configFrozen = false;
      if (!blob || typeof blob !== "object") return;
      const data = blob as Partial<Serialized>;
      if (data.config && typeof data.config === "object") config = { ...defaultConfig(), ...data.config };
      if (data.configFrozen === true) configFrozen = true;
      const parsed = parseState(data.state);
      if (parsed) state = parsed;
    },
  };

  function youFrom(player: PlayerRecord) {
    return {
      playerId: player.playerId,
      name: player.name,
      seat: player.seat,
      role: player.role,
      canConfig: host.hostId === player.playerId,
    };
  }

  function pushYourTurn(): void {
    if (!state || isOver(state)) return;
    for (const player of host.players.values()) {
      const color = seatToPlayer(player.seat);
      if (color === state.turn) {
        for (const [ws, att] of host.sessions) {
          if (att.playerId === player.playerId) {
            host.send(ws, "your_turn", { publicState: state });
          }
        }
      }
    }
  }

  function handleMove(ws: RoomSocket, payload: Record<string, unknown>): void {
    const session = host.requireJoined(ws);
    if (!session) return;
    const player = host.players.get(session.playerId);
    if (!player) {
      host.send(ws, "error", { message: "Join first" });
      return;
    }
    if (host.phase !== "playing" || !state || isOver(state)) {
      host.send(ws, "error", { message: "Game not in progress" });
      return;
    }
    const color = seatToPlayer(session.seat);
    if (color == null) {
      host.send(ws, "error", { message: "Spectators cannot move" });
      return;
    }
    if (state.turn !== color) {
      host.send(ws, "error", { message: "Not your turn" });
      return;
    }
    let index = -1;
    if (typeof payload.index === "number" && Number.isInteger(payload.index)) {
      index = payload.index;
    } else if (
      typeof payload.row === "number" &&
      typeof payload.col === "number" &&
      Number.isInteger(payload.row) &&
      Number.isInteger(payload.col)
    ) {
      if (!inBounds(payload.row, payload.col, SIZE)) {
        host.send(ws, "error", { message: "Invalid move" });
        return;
      }
      index = idx(payload.row, payload.col, SIZE);
    }
    const next = play(state, index);
    if (!next) {
      host.send(ws, "error", { message: "Invalid move" });
      return;
    }
    state = next;
    if (isOver(state)) host.setPhase("over");
    host.broadcast("state", { publicState: state });
    host.broadcast("move_applied", {
      action: { type: "move", index },
      by: youFrom(player),
      publicState: state,
      gameOver: isOver(state),
    });
    if (isOver(state)) host.broadcast("game_over", { winner: state.winner });
    else pushYourTurn();
    host.broadcastRoom();
    void host.persist();
  }

  function handleSurrender(ws: RoomSocket): void {
    const session = host.requireJoined(ws);
    if (!session || host.phase !== "playing" || !state) return;
    const color = seatToPlayer(session.seat);
    if (color == null) {
      host.send(ws, "error", { message: "Spectators cannot resign" });
      return;
    }
    state = { ...state, winner: color === 1 ? 2 : 1 };
    host.setPhase("over");
    host.broadcast("state", { publicState: state });
    host.broadcast("game_over", { winner: state.winner, winReason: "surrender" });
    host.broadcastRoom();
    void host.persist();
  }

  function handleRematch(ws: RoomSocket): void {
    const session = host.requireJoined(ws);
    if (!session) return;
    if (host.phase !== "over") {
      host.send(ws, "error", { message: "Rematch only after game over" });
      return;
    }
    if (!isSeatedSeat(session.seat)) {
      host.send(ws, "error", { message: "Spectators cannot rematch" });
      return;
    }
    const player = host.players.get(session.playerId);
    if (!player) return;
    player.rematch = true;
    const seated = host.seatedPlayers({ connectedOnly: true });
    if (seated.length >= 2 && seated.every((p) => p.rematch)) {
      for (const p of seated) {
        p.rematch = false;
        p.ready = false;
      }
      state = null;
      host.setPhase("lobby");
      host.broadcastRoom();
      api.tryStartGame();
      return;
    }
    host.broadcastRoom();
    void host.persist();
  }

  return api;
}
```

engine 必须导出 `SIZE` 和 `inBounds(row, col, size)`。

`onSetConfig`：建房者（`you.canConfig`）在大厅把菜单里的规则推过来，然后冻结。没有可调规则就忽略 payload、立刻 `configFrozen = true`。

## 3. `worker/games/<slug>/register.ts`

```ts
import { registerGameAdapter } from "../../multiplayer/registry";
import { createFooAdapter } from "./adapter";

registerGameAdapter("<slug>", createFooAdapter);
```

`worker/game-room.ts` 现有 import 旁边加一行：

```ts
import "./games/<slug>/register";
```

不要改 `wrangler.jsonc` 的 Durable Object 绑定。

## 4. `src/games/<slug>/online.ts`

```ts
import {
  formatRoomId,
  generateRoomCode as sharedGenerateRoomCode,
  parseRoomId,
  playUrl,
} from "../../../shared/multiplayer";
import type { GameState } from "../../../shared/<slug>/engine";
import {
  OnlineRoomClient,
  getOrCreatePlayerIdForGame,
  type CommonHandlers,
  type Phase,
  type RoomPlayer,
  type Seat,
} from "../../multiplayer/OnlineRoomClient";

export type { Phase, RoomPlayer, Seat };

const GAME_SLUG = "<slug>";

export function getOrCreatePlayerId(): string {
  return getOrCreatePlayerIdForGame(GAME_SLUG);
}

export function generateRoomCode(): string {
  return formatRoomId(GAME_SLUG, sharedGenerateRoomCode(6));
}

export function shareUrl(roomCode: string): string {
  const parsed = parseRoomId(roomCode) ?? parseRoomId(formatRoomId(GAME_SLUG, roomCode));
  const href = parsed ? playUrl(window.location.origin, parsed.roomId) : null;
  return href ?? `${window.location.origin}/play/${GAME_SLUG}`;
}

export type FooHandlers = {
  onWelcome?: CommonHandlers["onWelcome"];
  onRoom?: (payload: { players: RoomPlayer[]; phase: Phase; config: Record<string, unknown> }) => void;
  onStart?: (payload: Record<string, unknown>) => void;
  onState?: (payload: { publicState: GameState }) => void;
  onGameOver?: (payload: { winner: number; winReason?: string }) => void;
  onError?: CommonHandlers["onError"];
  onPeerLeft?: CommonHandlers["onPeerLeft"];
  onRoomClosed?: CommonHandlers["onRoomClosed"];
  onOpen?: CommonHandlers["onOpen"];
  onClose?: CommonHandlers["onClose"];
  onSeated?: (payload: { playerId: string; seat: Seat }) => void;
};

export class FooOnlineClient {
  private inner = new OnlineRoomClient(GAME_SLUG);

  connect(roomCode: string, handlers: FooHandlers): void {
    this.inner.connect(roomCode, {
      onWelcome: handlers.onWelcome,
      onRoom: (payload) => {
        handlers.onRoom?.({
          players: payload.players,
          phase: payload.phase,
          config: payload.config ?? {},
        });
      },
      onError: handlers.onError,
      onPeerLeft: handlers.onPeerLeft,
      onRoomClosed: handlers.onRoomClosed,
      onOpen: handlers.onOpen,
      onClose: handlers.onClose,
      onMessage: (type, payload) => {
        if (type === "seated") {
          const seated = payload.you as { playerId?: unknown; seat?: unknown } | undefined;
          if (seated && typeof seated.playerId === "string" && typeof seated.seat === "string") {
            handlers.onSeated?.({ playerId: seated.playerId, seat: seated.seat as Seat });
          }
        } else if (type === "start") {
          handlers.onStart?.(payload);
        } else if (type === "state" || type === "move_applied" || type === "your_turn") {
          const publicState = payload.publicState;
          if (publicState && typeof publicState === "object") {
            handlers.onState?.({ publicState: publicState as GameState });
          }
        } else if (type === "game_over") {
          handlers.onGameOver?.(payload as { winner: number; winReason?: string });
        }
      },
    });
  }

  join(opts: { playerId: string; name?: string }): boolean {
    return this.inner.join(opts);
  }

  claimSeat(seat: "red" | "blue" | "player"): boolean {
    return this.inner.send("claim_seat", { seat });
  }

  setConfig(config: Record<string, unknown>): boolean {
    return this.inner.send("set_config", config);
  }

  move(index: number): boolean {
    return this.inner.send("move", { index });
  }

  surrender(): boolean {
    return this.inner.send("surrender");
  }

  rematch(): boolean {
    return this.inner.send("rematch");
  }

  close(): void {
    this.inner.close();
  }
}
```

## 5. session 里接房间

房间编排写在 `play-room.ts`（进房 / 入座 / 断线 / `?room=`），不要塞进 `play.ts` 门面，也不要塞进 `online.ts` 线路封装。对照 `src/games/chroma-slide/play-room.ts`（拆完后）或未拆前的滑动色块 `enterRoom`。

**不要乐观更新**：点击只 `client.move(...)`，等 `onState` 改状态。

### URL

```ts
import { isShareRoomId, parseRoomId, roomIdForGame } from "../../../shared/multiplayer";
import { FooOnlineClient, generateRoomCode, getOrCreatePlayerId, shareUrl } from "./online";

function normalizeRoomCode(value: string): string {
  const raw = value.trim().toLowerCase();
  return parseRoomId(raw)?.roomId ?? raw;
}
```

- constructor / `syncContext`：`roomIdForGame(this.ctx.search.get("room") ?? "", SLUG)` 有值 → `enterRoom`；没了 → `leaveRoom`。
- 建房：`generateRoomCode()`，`this.ctx.setSearch` 写下 `room`。
- 离开：`setSearch(new URLSearchParams(), { replace: true })`。

### `persist()`

```ts
if (this.roomCode || this.settings.opponent === "online") return;
```

### `dispatch`

- `create-room` / 菜单 `start` 且 mode=online → 建房
- `join-room` → 校验 `isShareRoomId` 后写 URL
- `claim-seat` → `this.client?.claimSeat(action.id)`
- `surrender` / `rematch` / `leave-room` 对应 client 方法
- 点格子且 `this.roomCode`：只发给服务器

### `snapshot` 房间页

`this.roomCode` 有值时走房间快照，不要走本地 menu/play：

```ts
room: {
  title: ch.roomCodeLabel(this.roomCode),
  code: this.roomCode,
  shareUrl: shareUrl(this.roomCode),
  shareLabel: ch.copyLink,
  copiedLabel: ch.linkCopied,
  rules: { title: ch.rules, frozen: true, lines: [/* 已冻的规则 */] },
  roster: {
    youId: this.you?.playerId,
    players: this.players,
    claimable: this.roomPhase === "lobby" || this.roomPhase === "connecting",
    seats: [
      { id: "red", label: ch.seatRed, claimLabel: ch.claimRed },
      { id: "blue", label: ch.seatBlue, claimLabel: ch.claimBlue },
    ],
  },
},
```

大厅 `phase: "menu"`；`playing`/`over` 时 `phase: "play"` 并带 `chrome`。

### `enterRoom` 骨架

```ts
private enterRoom(code: string): void {
  clearUnfinishedProgress(); // 或 clearLocalProgress(SLUG)
  this.roomCode = code;
  this.phase = "menu";
  this.roomPhase = "connecting";
  const client = new FooOnlineClient();
  const playerId = getOrCreatePlayerId();
  this.client = client;
  client.connect(code, {
    onOpen: () => {
      client.join({ playerId });
      this.emit();
    },
    onWelcome: (payload) => {
      this.you = { playerId: payload.playerId, seat: payload.seat };
      if (this.roomPhase === "connecting") this.roomPhase = "lobby";
      if (payload.canConfig === true && this.pendingConfig === code) {
        this.pendingConfig = null;
        client.setConfig({ /* 菜单里选中的规则 */ });
      }
      this.emit();
    },
    onRoom: (payload) => {
      this.roomPhase = payload.phase;
      this.players = payload.players;
      const self = payload.players.find((p) => p.playerId === playerId);
      if (self) this.you = { playerId: self.playerId, seat: self.seat };
      this.emit();
    },
    onStart: () => {
      this.roomPhase = "playing";
      this.emit();
    },
    onState: (payload) => {
      const next = parseState(payload.publicState);
      if (next) {
        this.state = next;
        this.phase = "play";
        this.emit();
      }
    },
    onGameOver: () => {
      this.roomPhase = "over";
      this.emit();
    },
    onSeated: (payload) => {
      if (payload.playerId === playerId) this.you = payload;
      this.emit();
    },
    onError: (payload) => {
      this.roomError = payload.message;
      this.emit();
    },
    onPeerLeft: () => {
      this.peerHint = dict(this.ctx.locale).opponentLeft;
      this.emit();
    },
    onRoomClosed: () => {
      this.roomClosed = true;
      this.emit();
    },
    onClose: () => {
      if (!this.roomClosed) this.peerHint = dict(this.ctx.locale).reconnecting;
      this.emit();
    },
  });
}
```

建房时先把 `pendingConfig = code`，`onWelcome.canConfig` 时 `setConfig` 一次。

### preview

```ts
import { roomIdForGame } from "../../../shared/multiplayer";

const room = roomIdForGame(ctx.search.get("room") ?? "", "<slug>");
if (room) {
  return { phase: "menu", title: ch.roomCodeLabel(room), status: ch.roomConnecting };
}
```

### catalog

对战：`mode: "single-online"`，badge「单机/联机」。单人谜题房间可保持 `mode: "single"`。

### i18n 最少再加

`online` `createRoom` `joinRoom` `joinCode` `onlineSetupHint` `needRoomCode` `roomCodeLabel` `copyLink` `linkCopied` `claimRed` `claimBlue` `seatRed` `seatBlue` `roomConnecting` `roomClosed` `opponentLeft` `reconnecting` `resign` `rematch` `leaveRoom` `watching` `rules`

## 不要做

- 客户端先改棋盘再等服务器
- 给平台加 `black` / `white` 座位
- 分享链接省略游戏名（禁止裸 `?room=abc123`）
- 联机写 `saveLocalProgress`
- 在 `GameShell` 里写房间特例
