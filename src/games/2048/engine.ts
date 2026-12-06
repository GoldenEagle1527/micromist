export const SIZE = 4;
export const CELL_COUNT = SIZE * SIZE;
export const WIN_TILE = 2048;
export const SPAWN_FOUR_CHANCE = 0.1;

export type Dir = "left" | "right" | "up" | "down";

export type GameState = {
  board: number[];
  score: number;
  won: boolean;
  over: boolean;
};

export type MoveResult = {
  state: GameState;
  moved: boolean;
  merged: number[];
  spawnIndex: number | null;
};

export function emptyBoard(): number[] {
  return Array.from({ length: CELL_COUNT }, () => 0);
}

export function emptyState(): GameState {
  return { board: emptyBoard(), score: 0, won: false, over: false };
}

export function at(board: number[], row: number, col: number): number {
  return board[row * SIZE + col] ?? 0;
}

export function maxTile(board: number[]): number {
  let max = 0;
  for (const cell of board) {
    if (cell > max) max = cell;
  }
  return max;
}

export function emptyCells(board: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < board.length; i++) {
    if ((board[i] ?? 0) === 0) out.push(i);
  }
  return out;
}

function isPowerOfTwo(n: number): boolean {
  return n >= 2 && (n & (n - 1)) === 0;
}

export function parseBoard(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length !== CELL_COUNT) return null;
  const board: number[] = [];
  for (const cell of raw) {
    if (typeof cell !== "number" || !Number.isInteger(cell) || cell < 0) return null;
    if (cell !== 0 && !isPowerOfTwo(cell)) return null;
    if (cell > 1_048_576) return null;
    board.push(cell);
  }
  return board;
}

export function parseState(raw: unknown): GameState | null {
  if (raw == null || typeof raw !== "object") return null;
  const o = raw as Partial<GameState>;
  const board = parseBoard(o.board);
  if (!board) return null;
  if (typeof o.score !== "number" || !Number.isFinite(o.score) || o.score < 0) return null;
  const state: GameState = {
    board,
    score: Math.floor(o.score),
    won: o.won === true || maxTile(board) >= WIN_TILE,
    over: o.over === true,
  };
  if (!state.over && !hasMove(state.board)) state.over = true;
  return state;
}

function boardsEqual(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function reverseRows(board: number[]): number[] {
  const out = emptyBoard();
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      out[r * SIZE + c] = board[r * SIZE + (SIZE - 1 - c)] ?? 0;
    }
  }
  return out;
}

function transpose(board: number[]): number[] {
  const out = emptyBoard();
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      out[r * SIZE + c] = board[c * SIZE + r] ?? 0;
    }
  }
  return out;
}

function toLeft(board: number[], dir: Dir): number[] {
  switch (dir) {
    case "left":
      return board.slice();
    case "right":
      return reverseRows(board);
    case "up":
      return transpose(board);
    case "down":
      return reverseRows(transpose(board));
  }
}

function fromLeft(board: number[], dir: Dir): number[] {
  switch (dir) {
    case "left":
      return board;
    case "right":
      return reverseRows(board);
    case "up":
      return transpose(board);
    case "down":
      return transpose(reverseRows(board));
  }
}

function mapIndexFromLeft(index: number, dir: Dir): number {
  const r = Math.floor(index / SIZE);
  const c = index % SIZE;
  switch (dir) {
    case "left":
      return index;
    case "right":
      return r * SIZE + (SIZE - 1 - c);
    case "up":
      return c * SIZE + r;
    case "down":
      return (SIZE - 1 - c) * SIZE + r;
  }
}

function slideLine(row: number[]): { line: number[]; score: number; merged: boolean[] } {
  const tiles = row.filter((v) => v !== 0);
  const line: number[] = [];
  const merged: boolean[] = [];
  let score = 0;
  let i = 0;
  while (i < tiles.length) {
    const a = tiles[i] ?? 0;
    const b = tiles[i + 1] ?? 0;
    if (i + 1 < tiles.length && a === b) {
      const v = a * 2;
      line.push(v);
      merged.push(true);
      score += v;
      i += 2;
    } else {
      line.push(a);
      merged.push(false);
      i += 1;
    }
  }
  while (line.length < SIZE) {
    line.push(0);
    merged.push(false);
  }
  return { line, score, merged };
}

function slideLeft(board: number[]): { board: number[]; score: number; merged: number[] } {
  const next = emptyBoard();
  let score = 0;
  const merged: number[] = [];
  for (let r = 0; r < SIZE; r++) {
    const row: number[] = [];
    for (let c = 0; c < SIZE; c++) row.push(board[r * SIZE + c] ?? 0);
    const slid = slideLine(row);
    score += slid.score;
    for (let c = 0; c < SIZE; c++) {
      next[r * SIZE + c] = slid.line[c] ?? 0;
      if (slid.merged[c]) merged.push(r * SIZE + c);
    }
  }
  return { board: next, score, merged };
}

export function hasMove(board: number[]): boolean {
  if (emptyCells(board).length > 0) return true;
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const v = at(board, r, c);
      if (c + 1 < SIZE && at(board, r, c + 1) === v) return true;
      if (r + 1 < SIZE && at(board, r + 1, c) === v) return true;
    }
  }
  return false;
}

export function spawnTile(
  board: number[],
  rng: () => number = Math.random,
): { board: number[]; index: number; value: number } | null {
  const empties = emptyCells(board);
  if (empties.length === 0) return null;
  const pick = empties[Math.floor(rng() * empties.length)];
  if (pick == null) return null;
  const value = rng() < SPAWN_FOUR_CHANCE ? 4 : 2;
  const next = board.slice();
  next[pick] = value;
  return { board: next, index: pick, value };
}

export function newGame(rng: () => number = Math.random): GameState {
  let board = emptyBoard();
  const first = spawnTile(board, rng);
  if (first) board = first.board;
  const second = spawnTile(board, rng);
  if (second) board = second.board;
  return {
    board,
    score: 0,
    won: false,
    over: !hasMove(board),
  };
}

export function move(
  state: GameState,
  dir: Dir,
  rng: () => number = Math.random,
): MoveResult {
  if (state.over) {
    return { state, moved: false, merged: [], spawnIndex: null };
  }
  const aligned = toLeft(state.board, dir);
  const slid = slideLeft(aligned);
  const board = fromLeft(slid.board, dir);
  if (boardsEqual(board, state.board)) {
    return { state, moved: false, merged: [], spawnIndex: null };
  }
  const merged = slid.merged.map((index) => mapIndexFromLeft(index, dir));
  const spawned = spawnTile(board, rng);
  const nextBoard = spawned?.board ?? board;
  const won = state.won || maxTile(nextBoard) >= WIN_TILE;
  const next: GameState = {
    board: nextBoard,
    score: state.score + slid.score,
    won,
    over: !hasMove(nextBoard),
  };
  return {
    state: next,
    moved: true,
    merged,
    spawnIndex: spawned?.index ?? null,
  };
}

export function tileClass(value: number): string {
  if (value <= 0) return "";
  return `tile v${value}`;
}

export function keyToDir(key: string): Dir | null {
  switch (key) {
    case "ArrowLeft":
    case "a":
    case "A":
      return "left";
    case "ArrowRight":
    case "d":
    case "D":
      return "right";
    case "ArrowUp":
    case "w":
    case "W":
      return "up";
    case "ArrowDown":
    case "s":
    case "S":
      return "down";
    default:
      return null;
  }
}
