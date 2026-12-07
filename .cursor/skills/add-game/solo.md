# 单机模板

把 `<slug>`、`Foo`、`foo` 换成游戏名。文件一次性写完，不要先去读 2048 / 五子棋。

有残局续玩 → 写 `progress.ts` 并在 session 里 hydrate/persist。
有最佳/最近成绩 → 写 `scores.ts`。
纯开局即完、不要历史 → 两个文件都跳过，preview / snapshot 里不要 `records`。

## `src/games/<slug>/engine.ts`

棋规纯函数。单机可以放这里；以后要联机再搬到 `shared/<slug>/`（见 [online.md](online.md)）。

```ts
export const SIZE = 8;

export type Cell = 0 | 1 | 2;
export type Player = 1 | 2;

export type GameState = {
  board: Cell[];
  turn: Player;
  winner: 0 | 1 | 2 | 3; // 3 = 和
  lastMove: number | null;
};

export function idx(row: number, col: number, size = SIZE): number {
  return row * size + col;
}

export function inBounds(row: number, col: number, size = SIZE): boolean {
  return row >= 0 && row < size && col >= 0 && col < size;
}

export function emptyState(size = SIZE): GameState {
  return {
    board: Array<Cell>(size * size).fill(0),
    turn: 1,
    winner: 0,
    lastMove: null,
  };
}

export function isOver(state: GameState): boolean {
  return state.winner !== 0;
}

export function legalIndexes(state: GameState): number[] {
  if (isOver(state)) return [];
  const out: number[] = [];
  for (let i = 0; i < state.board.length; i++) {
    if (state.board[i] === 0) out.push(i);
  }
  return out;
}

export function canPlay(state: GameState, index: number): boolean {
  return legalIndexes(state).includes(index);
}

/** 合法返回下一状态，非法返回 null。 */
export function play(state: GameState, index: number): GameState | null {
  if (!canPlay(state, index)) return null;
  const board = state.board.slice();
  board[index] = state.turn;
  const winner = detectWinner(board, state.turn); // 自己实现
  return {
    board,
    turn: state.turn === 1 ? 2 : 1,
    winner,
    lastMove: index,
  };
}

export function parseState(raw: unknown): GameState | null {
  if (raw == null || typeof raw !== "object") return null;
  const o = raw as Partial<GameState>;
  if (!Array.isArray(o.board) || (o.turn !== 1 && o.turn !== 2)) return null;
  return {
    board: o.board.map((c) => (c === 1 || c === 2 ? c : 0)),
    turn: o.turn,
    winner: o.winner === 1 || o.winner === 2 || o.winner === 3 ? o.winner : 0,
    lastMove: typeof o.lastMove === "number" ? o.lastMove : null,
  };
}

function detectWinner(board: Cell[], who: Player): GameState["winner"] {
  void board;
  void who;
  return 0; // TODO: 胜负
}
```

## `src/games/<slug>/i18n.ts`

```ts
export type FooDict = {
  setupTitle: string;
  setupHint: string;
  start: string;
  newGame: string;
  continueGame: string;
  backSetup: string;
  confirmNewTitle: string;
  confirmNewBody: string;
  confirmOk: string;
  confirmCancel: string;
  yourTurn: string;
  overTitle: string;
  historyTitle: string;
  bestLabel: string;
  recentLabel: string;
  playedAt: (at: number) => string;
};

export const fooZh: FooDict = {
  setupTitle: "中文名",
  setupHint: "怎么玩，一两句。",
  start: "开始游戏",
  newGame: "新游戏",
  continueGame: "继续游戏",
  backSetup: "返回",
  confirmNewTitle: "开始新一局？",
  confirmNewBody: "当前棋盘会丢掉。",
  confirmOk: "确定",
  confirmCancel: "取消",
  yourTurn: "该你了",
  overTitle: "对局结束",
  historyTitle: "成绩记录",
  bestLabel: "最佳",
  recentLabel: "最近",
  playedAt: (at) =>
    new Date(at).toLocaleString("zh-CN", {
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
};

export const fooEn: FooDict = {
  setupTitle: "English Name",
  setupHint: "How to play, one or two sentences.",
  start: "Start",
  newGame: "New game",
  continueGame: "Continue game",
  backSetup: "Setup",
  confirmNewTitle: "Start a new game?",
  confirmNewBody: "The current board will be discarded.",
  confirmOk: "Confirm",
  confirmCancel: "Cancel",
  yourTurn: "Your turn",
  overTitle: "Game over",
  historyTitle: "Score history",
  bestLabel: "Best",
  recentLabel: "Recent",
  playedAt: (at) =>
    new Date(at).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
};
```

## `src/games/<slug>/board-cells.css`

棋子（改 class 名也可以，但 `paintCell` 要一致）。数字/色块把 `::after` 的 `content` 和背景换成自己的。

```css
.grid-cell.hint {
  box-shadow: inset 0 0 0 calc(2.5px * var(--grid-mark-scale, 1)) var(--grid-ring-hint);
  border-radius: calc(3px * var(--grid-mark-scale, 1));
}

.grid-cell.last {
  box-shadow: inset 0 0 0 calc(2.5px * var(--grid-mark-scale, 1)) var(--grid-ring-last);
  border-radius: calc(3px * var(--grid-mark-scale, 1));
}

.grid-cell.disc-black::after,
.grid-cell.disc-white::after {
  --r: max(3px, calc(var(--grid-cell-size, 32px) * 0.22));
  --sy: calc(var(--r) * 0.12);
  content: "";
  position: absolute;
  pointer-events: none;
}

.grid-cell.disc-black::after {
  inset: 0;
  background-image:
    radial-gradient(circle at 50% 50%, var(--grid-piece-black) 0 var(--r), transparent calc(var(--r) + 0.5px)),
    radial-gradient(circle at 50% calc(50% + var(--sy)), var(--grid-piece-shadow) 0 var(--r), transparent calc(var(--r) + 0.5px));
}

.grid-cell.disc-white::after {
  left: 50%;
  top: 50%;
  width: calc(var(--r) * 2);
  height: calc(var(--r) * 2);
  border-radius: 50%;
  transform: translate(-50%, -50%);
  background: var(--grid-piece-white);
  box-shadow:
    0 var(--sy) 0 var(--grid-piece-shadow),
    inset 0 0 0 max(1px, calc(var(--grid-cell-size, 32px) * 0.03)) var(--grid-piece-white-edge);
}
```

## `src/games/<slug>/progress.ts`（可选）

```ts
import type { ShellAction } from "../../platform/play";
import { clearLocalProgress, loadLocalProgress, saveLocalProgress } from "../local-persist";
import { parseState, type GameState } from "./engine";
import type { FooDict } from "./i18n";

export const SLUG = "<slug>";

export type FooPersist = {
  screen: "playing";
  state: GameState;
};

export function loadUnfinishedProgress(): FooPersist | null {
  const data = loadLocalProgress<FooPersist>(SLUG);
  if (!data || data.screen !== "playing") return null;
  const state = parseState(data.state);
  if (!state || state.winner !== 0) {
    if (state?.winner) clearLocalProgress(SLUG);
    return null;
  }
  return { screen: "playing", state };
}

export function saveUnfinishedProgress(data: FooPersist): void {
  if (data.state.winner !== 0) {
    clearLocalProgress(SLUG);
    return;
  }
  saveLocalProgress<FooPersist>(SLUG, data);
}

export function clearUnfinishedProgress(): void {
  clearLocalProgress(SLUG);
}

export function menuActions(ch: FooDict): ShellAction[] {
  const saved = loadUnfinishedProgress();
  if (!saved) return [{ id: "start", label: ch.start, kind: "primary" }];
  return [
    {
      id: "new-game",
      label: ch.newGame,
      kind: "ghost",
      confirm: {
        title: ch.confirmNewTitle,
        body: ch.confirmNewBody,
        ok: ch.confirmOk,
        cancel: ch.confirmCancel,
      },
    },
    { id: "resume", label: ch.continueGame, kind: "primary" },
  ];
}
```

## `src/games/<slug>/scores.ts`（可选）

```ts
import { createScoreStore, type ScoreBoardState } from "../local-scores";
import type { FooDict } from "./i18n";

export type FooRun = { at: number; winner: 0 | 1 | 2 | 3 };

export type FooScores = ScoreBoardState<FooRun>;

function parseRun(raw: unknown): FooRun | null {
  if (raw == null || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.at !== "number" || !Number.isFinite(o.at)) return null;
  const winner = o.winner === 1 || o.winner === 2 || o.winner === 3 ? o.winner : 0;
  return { at: o.at, winner };
}

const store = createScoreStore<FooRun>({
  game: "<slug>",
  parse: parseRun,
  isBetter: (candidate, current) => !current || candidate.at >= current.at,
});

export function loadScores(): FooScores {
  return store.load();
}

export function recordRun(run: FooRun): { scores: FooScores; isNewBest: boolean } {
  return store.record(run);
}

export function formatRun(run: FooRun, ch: FooDict) {
  return {
    title: run.winner === 3 ? "—" : String(run.winner),
    meta: ch.playedAt(run.at),
  };
}
```

`formatRun` 的 `meta` 用 i18n 里的日期函数（对照 2048 的 `playedAt`）。`isBetter` 按游戏规则写（分数高 / 步数少 / 时间短）。

成绩面板用现成的：

```ts
import { scoreRecordsPane } from "../local-scores";
records: scoreRecordsPane(loadScores(), {
  title: ch.historyTitle,
  bestLabel: ch.bestLabel,
  recentLabel: ch.recentLabel,
  format: (run) => formatRun(run, ch),
}),
```

## `src/games/<slug>/play-preview.ts`

**禁止 import `play.ts` / session。** 首屏快照要轻。

```ts
import type { GamePreview } from "../../platform/play";
import { fooEn, fooZh } from "./i18n";
import { menuActions } from "./progress";

export const preview: GamePreview = (ctx) => {
  const ch = ctx.locale === "zh" ? fooZh : fooEn;
  return {
    phase: "menu",
    title: ch.setupTitle,
    hint: ch.setupHint,
    actions: menuActions(ch),
  };
};
```

有 `scores.ts` 时在这里加 `records`（同上 `scoreRecordsPane`）。有联机时若 `roomIdForGame(ctx.search.get("room") ?? "", "<slug>")` 有值，只返回「连接中」的 menu 快照（见 [online.md](online.md)）。

## session 模块（不要一个上帝类）

对照 `src/games/2048/play*.ts`。状态放在 `play-state.ts` 的可变对象上，模块用函数操作它。`play.ts` 只实现 `GameSession` 并转发。不要抽 `BaseGameSession`。

| 文件 | 职责 |
| --- | --- |
| `play-state.ts` | 可变状态 + `createPlayState` |
| `play-chrome.ts` | `snapshot()`、顶栏颜色、菜单/弹层文案 |
| `play-board.ts` | `bindBoard`、`paintCell`、点击/滑动、`destroyGrid` |
| `play-match.ts` | 开局/续玩/回菜单/`persist`/`emit` |
| `play.ts` | 薄门面 + `playModule` |
| `play-room.ts` | 仅联机：见 [online.md](online.md) |

棋盘接线仍是 `createGridBoard`（见 [SKILL.md](SKILL.md)）。`bindBoard` 写在 `play-board.ts`，给 `grid.surface` 绑 `onclick` / `onmousemove`。

`play.ts` 门面只做转发（完整函数体照 2048 的 `play.ts`）：`subscribe` / `syncContext` / `destroy` / `choose` / `back` / `setParam` / `dispatch` / `bindBoard` / `snapshot`。`dispatch` 里同时认 `action.type === "ui" ? action.id : action.type`。

无 `progress.ts` 时：删掉 hydrate/persist/`menuActions`，菜单只留 `{ id: "start", label: ch.start, kind: "primary" }`。

## 非点击输入（滑动 / 方向键）

不要改棋盘壳。在 `bindBoard` 里给 `grid.surface` 或 `window` 绑事件，在 `destroyGrid` 里卸掉。方向映射自己写。滑动阈值自定（2048 用 36px）。`isHoverValid` 可恒返回 `false`。

## 菜单参数

`snapshot().params.fields` 用 `select` / `number` / `text`。`setParam` 改本地 settings 再 `emit()`。preview 里给**同一组**字段的默认值，这样首屏和 session 加载后不跳。
