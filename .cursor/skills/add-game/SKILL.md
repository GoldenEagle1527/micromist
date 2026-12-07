---
name: add-game
description: >-
  Adds a new board game to micromist: catalog, GameSession, createGridBoard,
  zh/en copy, local persist, optional share-link rooms and Agent play.
  Use when adding a game, a new slug, catalog entry, play.ts, GameSession,
  board-cells.css, worker adapter, or agent-guide.
---

# 加入新游戏

先读本文件，按层做。**不要先去翻现有游戏源码。**

| 要做的 | 打开 |
| --- | --- |
| 仅单机 | [solo.md](solo.md) |
| 还要联机 | 再读 [online.md](online.md) |
| 还要 Agent | 再读 [agent.md](agent.md) |

模板缺一块、无法编译时，才打开文末「缺了才读」里的那一个文件。

## 开工前

1. 必须是 **n×n 方格棋盘、纯 2D**。一格要内部 HTML / 可点单颗子 → **停下来问用户**（壳现在没有这扇门）。
2. 用户没说联机 / Agent → **只做单机**。
3. 新游戏默认 `audience: "staging"`（只上测试站）。用户明确说上正式站再改 `"all"`。
4. 动手前打备份：`git tag backup-pre-<slug>`（工作分支 `staging`）。
5. slug：小写 + 连字符，如 `hex-pal`。目录名 = slug。

## 硬约束（违反即错）

规范原文在规则里，这里是操作版：

- 壳不按 slug 分支。不要改 `PlayPage` / `GameShell` 给某一款游戏开特例。
- 棋盘只有一套：`createGridBoard`。不要 canvas、不要 Phaser、不要第二套棋盘、不要给 `GridCellPaint` 加字段。
- 菜单 / 顶栏 chrome / 房间 / 弹层走 `snapshot()`。棋盘只走 `bindBoard`。不要给快照加棋盘内 HUD。
- 格子不能塞子节点。点、子、色块、描边用游戏 CSS 的 `::after` / `box-shadow` + `className`。
- 文案中英分版，站点一次只显示一种语言。游戏自己的 `i18n.ts`，snapshot 里只放已经本地化的字符串。
- 单机进度只用 `src/games/local-persist.ts` / `src/games/local-scores.ts`（底层 `game-store`）。禁止自建存储。联机（`opponent === "online"` 或房间页）**不写**本地进度。
- 不要新 Durable Object、不要 D1/KV/R2、不要账号库。联机挂到已有 `GameRoom`。
- TypeScript `erasableSyntaxOnly`：不要写 constructor parameter properties。写成 `constructor(ctx: SessionContext) { this.ctx = ctx; }`。
- 大厅进场动效已撤销，不要重开。验收观感交给用户在测试站看，不要用无头浏览器截图证明。

规则原文（只需在冲突时打开）：

- [play-platform.mdc](../../rules/play-platform.mdc)
- [grid-board.mdc](../../rules/grid-board.mdc)
- [multiplayer.mdc](../../rules/multiplayer.mdc)
- [agent-play.mdc](../../rules/agent-play.mdc)
- [product.mdc](../../rules/product.mdc) · [stack.mdc](../../rules/stack.mdc) · [workflow.mdc](../../rules/workflow.mdc)

## 层 0 — catalog（每种模式都做）

在 `src/games/catalog.ts`：

1. 顶部加：`import { preview as previewFoo } from "./<slug>/play-preview";`
2. `games` 数组末尾加一项（先上测试站）：

```ts
{
  slug: "<slug>",
  mode: "single", // 对战联机改 "single-online"；单人谜题房间可保持 "single"
  title: { zh: "中文名", en: "English Name" },
  blurb: { zh: "一句中文。", en: "One English sentence." },
  badge: { zh: "单机", en: "Offline" }, // 有联机：{ zh: "单机/联机", en: "Offline / Online" }
  audience: "staging",
  preview: previewFoo,
  loadPlay: loadOnce(() => import("./<slug>/play").then((m) => m.playModule)),
},
```

不要改 `PlayPage`。首页出不出卡片由 `audience` 决定。

## 层 1 — 单机

按 [solo.md](solo.md) 一次性写下这些文件（把 `<slug>` / `Foo` 换成游戏名）：

```
src/games/<slug>/engine.ts
src/games/<slug>/i18n.ts
src/games/<slug>/board-cells.css
src/games/<slug>/play-preview.ts
src/games/<slug>/play.ts            # GameSession 门面
src/games/<slug>/play-state.ts
src/games/<slug>/play-chrome.ts     # snapshot
src/games/<slug>/play-board.ts      # bindBoard
src/games/<slug>/play-match.ts      # 本机 / persist
src/games/<slug>/progress.ts        # 有残局再写
src/games/<slug>/scores.ts          # 有最佳/最近成绩再写
```

不要写成一个上帝类。样板是 `src/games/2048/play*.ts`。有联机再加 `play-room.ts`（见 [online.md](online.md)）。不要抽 `BaseGameSession`。

棋盘接线固定这样写，不要发明别的：

```ts
this.grid = createGridBoard(host, {
  css: boardCss, // import boardCss from "./board-cells.css?raw"
  get size() { return n; },
  paintCell: (row, col) => ({ className: "…" }),
  isHoverValid: (row, col) => /* 能否点；不传则一律合法 */,
});
this.grid.surface.onclick = (e) => {
  const cell = this.grid!.pixelToCell(e.clientX, e.clientY);
};
```

盘面变了调 `this.grid.render()` 或 `resize()`。要把某格挪进手机视野：`revealCell(row, col)`。

### 壳怎么调 session（不要去读 GameShell）

| 用户操作 | 壳调用 |
| --- | --- |
| 菜单项 | `choose(itemId)` |
| 顶栏/菜单按钮 | `dispatch({ type: "ui", id })` |
| 参数 | `setParam(id, value)` |
| 入座芯片 | `dispatch({ type: "claim-seat", id })` |
| 弹层确定 | `dispatch({ type: "ui", id: dialog.actionId })` |
| 弹层取消 | `dispatch({ type: "ui", id: "dismiss-dialog" })` |
| locale / `?room=` 变了 | `syncContext()` |

`dispatch` 里同时认 `action.type === "ui" ? action.id : action.type`。

### 棋盘 CSS

平台占用，游戏 class **不要用**：`grid-cell` `is-light` `is-dark` `is-hover-valid` `is-hover-invalid` `grid-cell-hover`。

内容色（浅/深会换）用 `var(--…)`：`--grid-tint-red/blue` `--grid-emphasis` `--grid-ring-last/hint` `--grid-piece-red/blue/black/white/neutral/shadow` `--grid-piece-white-edge`。描边粗细跟手机缩放：`--grid-mark-scale`。

现成 class 习惯（自己的 CSS 里实现，不要改壳）：

- 双方棋：`seat-red` / `seat-blue` + `disc-black` / `disc-white` + `last` / `hint`
- 色块：`tile` + `tile-N` + `hint`
- 数字格：`tile` + `v2` / `v4` / …（数字写在 `::after { content }`）

## 层 2 — 联机

用户明确要分享链接房间时才做。按 [online.md](online.md)。

要点：

- 棋规搬到 `shared/<slug>/`，`src/games/<slug>/engine.ts` 只 `export * from "../../../shared/<slug>/engine"`。Worker **禁止** import `src/`。
- adapter 门面 + `adapter-state.ts` / `adapter-match.ts` / `adapter-view.ts` + `register.ts`，并在 `worker/game-room.ts` 加一行 import。不要新 DO。不要抽 `BaseAdapter`。
- 座位只用 `red` / `blue` / `player` / `spectator`。棋色叫法在 UI / adapter 里映射（五子：`red`=黑、`blue`=白）。
- 分享链接：`/play/<slug>?room=<slug>:<code>`。建房后规则冻结。进房默认观战，`claim_seat` 入座，坐满（或单人座 `player` 入座）开局。
- 客户端包 `OnlineRoomClient`，服务端权威，不做乐观更新。联机不写 local persist。
- 现有约定（座位、冻结、开局）套不上 → **先问用户**，不要改共用壳、不要扩展座位枚举。

## 层 3 — Agent

用户明确要「跟 AI 玩」时才做。按 [agent.md](agent.md)。

要点：结构化观测（含 `legalActions`），中英两份 `docs/agent-ws-<slug>*.md`，接到 `worker/agent-guide.ts` 和 `shared/agent/catalog.ts`。不要改官方客户端，默认动作仍是 `move` + `{row,col}` / `{index}`。

## 完工

1. `npm run check`（就是 `tsc -b --pretty false`）。不要主动跑完整测试套件。
2. 用户要看时：`git push origin staging` 然后 `npm run deploy:staging`。不要拿本机 Vite 当验收。
3. 正式站：用户说「发版 / 生产 / 过审 / ship / LGTM / 通过」才 merge `main` 并 `npm run deploy`。把 `audience` 改为 `"all"` 也要等这句话。

提交（用户明确说提交才做）：作者保持仓库约定；说明前缀用 slug（`hex-pal:`）。catalog + 游戏文件一次；若动了 `src/platform` / `worker/multiplayer` 另一次 `platform:`。

## 不要做

- 改 `PlayPage` / `GameShell` / `grid-board.ts` 的绘制模型
- 给某一格塞 DOM、canvas、Phaser
- 新 Durable Object、KV、D1、账号
- 联机写 IndexedDB 进度
- 中英混在同一段给玩家看的文案
- 没问就把游戏设成 `audience: "all"`
- 大厅进场动效、广告、赞赏

## 缺了才读（一次只开一个）

| 缺什么 | 打开 |
| --- | --- |
| 单机 session 编译不过 | `src/games/2048/play.ts`（无房间）或 `src/games/gomoku/play.ts`（有菜单参数） |
| 格子外观 | `src/games/gomoku/board-cells.css`（棋子）或 `src/games/2048/board-cells.css`（数字） |
| 成绩面板 | `src/games/2048/scores.ts` |
| 两人对战房间 | `src/games/gomoku/online.ts` + `worker/games/gomoku/adapter*.ts` |
| 单人谜题房间 | `worker/games/chroma-slide/adapter*.ts` |
| Agent 观测 | `shared/chroma-slide/observe.ts` |
| Agent 协议正文语气 | `docs/agent-ws-gomoku.zh.md` |
