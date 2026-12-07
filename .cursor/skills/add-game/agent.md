# Agent 模板

用户明确要把这款游戏进「跟 AI 玩」才做。联机房间必须先能玩，因为 Agent 走同一条 WebSocket。

约定原文：[agent-play.mdc](../../rules/agent-play.mdc)。

不要改 `public/agent-clients/server.mjs` / `server.py`（生成物）。默认动作是 `move`，payload 为 `{row,col}` 或 `{index}`，且必须出现在 `legalActions`。新动作类型先问用户。客户端源码在 `agent-clients/node/` 与 `agent-clients/python/`，改完跑 `npm run build:agent-clients`。

不要在游戏设置页放「复制给 AI」的提示。入口只有首页卡片 → `/agent`。

## 1. `shared/<slug>/observe.ts`

盘面必须是结构化观测，含当前座位能下的 `legalActions`。不要让 Agent 靠截图。

```ts
import type { Phase, Seat } from "../multiplayer";
import { SIZE, isOver, legalIndexes, type GameState } from "./engine";

export type FooMove = {
  type: "move";
  row: number;
  col: number;
  index: number;
};

export type FooObservation = {
  game: "<slug>";
  phase: Phase;
  you: {
    playerId: string;
    name: string;
    seat: Seat;
    canConfig?: boolean;
  };
  publicState: GameState | null;
  legalActions: FooMove[];
};

export function legalMovesFor(state: GameState | null, seat: Seat, phase: Phase, seatPlayer: 1 | 2 | null): FooMove[] {
  if (!state || phase !== "playing" || isOver(state) || seatPlayer == null) return [];
  if (state.turn !== seatPlayer) return [];
  return legalIndexes(state).map((index) => ({
    type: "move",
    index,
    row: Math.floor(index / SIZE),
    col: index % SIZE,
  }));
}

export function buildFooObservation(input: {
  phase: Phase;
  you: FooObservation["you"];
  state: GameState | null;
  seatPlayer: 1 | 2 | null;
}): FooObservation {
  return {
    game: "<slug>",
    phase: input.phase,
    you: input.you,
    publicState: input.state,
    legalActions: legalMovesFor(input.state, input.you.seat, input.phase, input.seatPlayer),
  };
}
```

adapter 在 `your_turn` / `observation` / `onReclaimSync` 里发这个对象：

```ts
host.send(ws, "your_turn", { observation: buildFooObservation(...) });
host.send(ws, "observation", { observation: buildFooObservation(...) });
```

`onMessage` 认 `observe`：回当前观测。认 `act` 时若 `payload.type === "move"` 走同一套 `handleMove`。

## 2. 协议正文

新建两份，结构对齐、语言分开，不要中英混在同一文件：

- `docs/agent-ws-<slug>.zh.md`
- `docs/agent-ws-<slug>.md`

骨架（中文稿；英文稿同结构）：

```markdown
# <中文名> WebSocket

在和人类相同的房间 WebSocket 上下 `<slug>`。服务器推送回合和棋盘。没有 MCP。

平台座位是 `red` 和 `blue`。（若单人谜题：只有 `player`。）

## 端点

GET /ws/<slug>:<code>
Upgrade: websocket

join 不占座。下棋时对座位发送 `claim_seat`。坐满且连着才开局。

只使用文本帧：

{ "type": "join", "payload": { "playerId": "agent-a", "name": "Agent A" } }

看到文本帧 ping 和 pong 时忽略。

## 官方本机客户端

全站共用一份，从当前 host 下载：

- `/agent-clients/server.mjs`
- `/agent-clients/server.py`

node server.mjs --origin "$ORIGIN"

在 127.0.0.1 上从端口 18780 起绑定，被占用则依次加一。

## 本机 HTTP

- GET /state — you、turn、board、legalActions、phase、roomCode、result
- GET /wait?event=your_turn
- POST /move — `{"row":n,"col":n}` 或 `{"index":n}`，且该格须在 legalActions 里
- POST /seat — `{"seat":"red"}` 等
- POST /shutdown

## 观测

`your_turn` 带 `observation`，其中有 `legalActions`。

## 配置

房间仍在大厅且 `you.canConfig` 为 true 时可以 `set_config`。对局开始后冻结。
```

把胜负、座位含义、棋盘尺寸、合法着写清楚。提示词只说明如何下载与使用，不限制、也不引导 AI 怎么选着。

## 3. 接到 Worker 指南

`worker/agent-guide.ts`：

```ts
import fooEn from "../docs/agent-ws-<slug>.md?raw";
import fooZh from "../docs/agent-ws-<slug>.zh.md?raw";
```

`handleAgentGuide` 的 map 里加：

```ts
"<slug>": { en: fooEn, zh: fooZh },
```

## 4. `shared/agent/catalog.ts`

`agentGames` 数组加一项：

```ts
{
  slug: "<slug>",
  title: { zh: "中文名", en: "English Name" },
  seats: ["red", "blue"], // 或 ["player"]
  summary: {
    zh: "两座 red / blue。… 坐满开局。",
    en: "Two seats, red and blue. … Play starts when both seats are filled.",
  },
},
```

不要改 `/agent` 页去列游戏；列表权威在 `GET /agent-guide`。

## 不要做

- 改官方 Node/Python 客户端来迁就一款游戏
- 观测里只给截图或自然语言盘面、不给 `legalActions`
- 中英写在同一段指南里
- 在各游戏设置页再放 Agent 复制提示
- 给平台加 `black` / `white` 座位
