export type Game2048Dict = {
  setupTitle: string;
  setupHint: string;
  start: string;
  newGame: string;
  adjustSettings: string;
  playAgain: string;
  continuePlay: string;
  confirmNewTitle: string;
  confirmNewBody: string;
  confirmSetupTitle: string;
  confirmSetupBody: string;
  confirmCancel: string;
  confirmOk: string;
  winModalTitle: string;
  winMessage: (score: number) => string;
  overModalTitle: string;
  overMessage: (score: number) => string;
  historyTitle: string;
  bestLabel: string;
  recentLabel: string;
  emptyHistory: string;
  playedAt: (at: number) => string;
  durationLabel: (ms: number) => string;
  scoreCount: (score: number) => string;
  maxTileLabel: (tile: number) => string;
  newBestBadge: string;
};

function formatDurationEn(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem ? `${m}m ${rem}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const min = m % 60;
  return min ? `${h}h ${min}m` : `${h}h`;
}

function formatDurationZh(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem ? `${m} 分 ${rem} 秒` : `${m} 分`;
  const h = Math.floor(m / 60);
  const min = m % 60;
  return min ? `${h} 小时 ${min} 分` : `${h} 小时`;
}

export const game2048En: Game2048Dict = {
  setupTitle: "2048",
  setupHint:
    "Slide tiles with arrow keys, WASD, or a swipe. Matching numbers merge. Reach 2048 — you can keep going after that.",
  start: "Start",
  newGame: "New game",
  adjustSettings: "Setup",
  playAgain: "Play again",
  continuePlay: "Keep going",
  confirmNewTitle: "Start a new game?",
  confirmNewBody: "The current board will be discarded.",
  confirmSetupTitle: "Back to setup?",
  confirmSetupBody: "Leave this board and return to the start screen.",
  confirmCancel: "Cancel",
  confirmOk: "Confirm",
  winModalTitle: "You reached 2048",
  winMessage: (score) => `Score ${score}. Keep going, or start a new board.`,
  overModalTitle: "No moves left",
  overMessage: (score) => `Score ${score}.`,
  historyTitle: "Score history",
  bestLabel: "Best",
  recentLabel: "Recent",
  emptyHistory: "No finished games yet — play a round to see history here.",
  playedAt: (at) =>
    new Date(at).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
  durationLabel: formatDurationEn,
  scoreCount: (score) => `${score} pts`,
  maxTileLabel: (tile) => `max ${tile}`,
  newBestBadge: "New best",
};

export const game2048Zh: Game2048Dict = {
  setupTitle: "2048",
  setupHint:
    "用方向键、WASD 或在棋盘上滑动。相同数字相撞会合成为两倍。合成 2048 即过关，之后还可以继续玩。",
  start: "开始游戏",
  newGame: "新一局",
  adjustSettings: "返回",
  playAgain: "再来一局",
  continuePlay: "继续玩",
  confirmNewTitle: "开始新一局？",
  confirmNewBody: "当前棋盘会丢掉。",
  confirmSetupTitle: "返回开始页？",
  confirmSetupBody: "将离开当前对局并回到说明页。",
  confirmCancel: "取消",
  confirmOk: "确定",
  winModalTitle: "合成 2048",
  winMessage: (score) => `本局 ${score} 分。可以继续玩，或开新一局。`,
  overModalTitle: "没有空位了",
  overMessage: (score) => `本局 ${score} 分。`,
  historyTitle: "成绩记录",
  bestLabel: "最高分",
  recentLabel: "最近",
  emptyHistory: "还没有终局记录，打完一局后会显示在这里。",
  playedAt: (at) =>
    new Date(at).toLocaleString("zh-CN", {
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
  durationLabel: formatDurationZh,
  scoreCount: (score) => `${score} 分`,
  maxTileLabel: (tile) => `最大 ${tile}`,
  newBestBadge: "新纪录",
};
