export type ChromaDict = {
  setupTitle: string;
  setupHint: string;
  difficulty: string;
  easy: string;
  normal: string;
  hard: string;
  colors: string;
  presetBlurb: (size: number, colors: number, side: number) => string;
  start: string;
  newGame: string;
  continueGame: string;
  backSetup: string;
  stepsHud: string;
  playHint: string;
  winMessage: (steps: number) => string;
  reshuffle: string;
  adjustSettings: string;
  playAgain: string;
  confirmReshuffleTitle: string;
  confirmReshuffleBody: string;
  confirmNewTitle: string;
  confirmNewBody: string;
  confirmCancel: string;
  confirmOk: string;
  boardAria: string;
  emptyAria: string;
  tileAria: (color: number, row: number, col: number) => string;
  historyTitle: string;
  bestLabel: string;
  recentLabel: string;
  emptyHistory: string;
  playedAt: (at: number) => string;
  durationLabel: (ms: number) => string;
  stepsCount: (steps: number) => string;
  winModalTitle: string;
  newBestBadge: string;
  agentInviteLine: string;
  agentInviteCopied: string;
  agentInviteFailed: string;
  roomTitle: string;
  roomWaiting: string;
  roomClaim: string;
  roomYouSolve: string;
  roomWatching: (name: string) => string;
  roomSolved: (steps: number) => string;
  roomClosed: string;
  roomBack: string;
  roomCode: (code: string) => string;
  roomConnecting: string;
  roomReconnecting: string;
  roomSpectatorHint: string;
  copyLink: string;
  linkCopied: string;
  spectatorsLabel: string;
  spectatorsEmpty: string;
  staySpectating: string;
  rulesTitle: string;
  rulesFrozen: string;
  seatPlayer: string;
  seatEmpty: string;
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

export const chromaEn: ChromaDict = {
  setupTitle: "Chroma Slide",
  setupHint:
    "Gather each color into one solid square (empty may sit inside a block). Click a tile on the empty cell's row or column to slide the whole run — that counts as 1 step.",
  difficulty: "Difficulty",
  easy: "Easy",
  normal: "Normal",
  hard: "Hard",
  colors: "colors",
  presetBlurb: (size, colors, side) =>
    `${size}×${size} board · ${colors} colors · each forms a ${side}×${side} square`,
  start: "Start",
  newGame: "New game",
  continueGame: "Continue game",
  backSetup: "← Setup",
  stepsHud: "Steps",
  playHint:
    "Click a tile on the empty cell's row or column to slide. Goal: each color forms one solid square (empty may sit inside a block).",
  winMessage: (steps) => `Cleared in ${steps} steps!`,
  reshuffle: "Shuffle",
  adjustSettings: "Setup",
  playAgain: "Play again",
  confirmReshuffleTitle: "Shuffle again?",
  confirmReshuffleBody: "Steps reset to zero and the board is randomized.",
  confirmNewTitle: "Start a new game?",
  confirmNewBody: "The current board will be discarded.",
  confirmCancel: "Cancel",
  confirmOk: "Confirm",
  boardAria: "Chroma Slide board",
  emptyAria: "Empty cell",
  tileAria: (color, row, col) => `Color ${color}, row ${row}, column ${col}`,
  historyTitle: "Score history",
  bestLabel: "Best",
  recentLabel: "Recent",
  emptyHistory: "No clears yet — finish a puzzle to see history here.",
  playedAt: (at) =>
    new Date(at).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
  durationLabel: formatDurationEn,
  stepsCount: (steps) => `${steps} steps`,
  winModalTitle: "Puzzle cleared",
  newBestBadge: "New best",
  agentInviteLine: "Let an AI solve it: click to copy a prompt.",
  agentInviteCopied: "Copied",
  agentInviteFailed: "Copy failed",
  roomTitle: "Shared puzzle",
  roomWaiting: "Waiting for someone to sit. The puzzle starts when the player seat is taken.",
  roomClaim: "Sit and solve",
  roomYouSolve: "You are solving this puzzle.",
  roomWatching: (name) => `Watching ${name}`,
  roomSolved: (steps) => `Solved in ${steps} steps.`,
  roomClosed: "This room closed.",
  roomBack: "Back to local play",
  roomCode: (code) => `Room ${code}`,
  roomConnecting: "Connecting…",
  roomReconnecting: "Network drop — reconnecting…",
  roomSpectatorHint: "You are watching. Slides come from the seated player.",
  copyLink: "Copy share link",
  linkCopied: "Link copied",
  spectatorsLabel: "Spectators",
  spectatorsEmpty: "No spectators yet",
  staySpectating: "You enter as a spectator. Sit to solve.",
  rulesTitle: "This puzzle",
  rulesFrozen: "Frozen after create",
  seatPlayer: "Player",
  seatEmpty: "Open",
};

export const chromaZh: ChromaDict = {
  setupTitle: "滑动色块",
  setupHint:
    "把每种颜色收成一块正方形（空位可落在某色块内）。点击与空格同行或同列的色块，整段滑向空格，计 1 步。",
  difficulty: "难度",
  easy: "简单",
  normal: "普通",
  hard: "困难",
  colors: "色",
  presetBlurb: (size, colors, side) =>
    `${size}×${size} 棋盘 · ${colors} 种颜色 · 每种收成 ${side}×${side} 正方形`,
  start: "开始游戏",
  newGame: "新游戏",
  continueGame: "继续游戏",
  backSetup: "← 返回设置",
  stepsHud: "步数",
  playHint:
    "点击与空格同行或同列的色块，整段滑过去。目标：每种颜色收成一块正方形（空位可落在某个色块里）。",
  winMessage: (steps) => `完成！共用 ${steps} 步`,
  reshuffle: "洗牌",
  adjustSettings: "返回",
  playAgain: "再来一局",
  confirmReshuffleTitle: "重新洗牌？",
  confirmReshuffleBody: "当前步数会清零，棋盘会重新随机摆放。",
  confirmNewTitle: "开始新一局？",
  confirmNewBody: "当前棋盘会丢掉。",
  confirmCancel: "取消",
  confirmOk: "确定",
  boardAria: "滑动色块棋盘",
  emptyAria: "空位",
  tileAria: (color, row, col) => `颜色 ${color}，第 ${row} 行第 ${col} 列`,
  historyTitle: "成绩记录",
  bestLabel: "最佳",
  recentLabel: "最近",
  emptyHistory: "还没有通关记录，完成一局后会显示在这里。",
  playedAt: (at) =>
    new Date(at).toLocaleString("zh-CN", {
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
  durationLabel: formatDurationZh,
  stepsCount: (steps) => `${steps} 步`,
  winModalTitle: "通关",
  newBestBadge: "新最佳",
  agentInviteLine: "让 AI 来解：点我复制发给它",
  agentInviteCopied: "已复制",
  agentInviteFailed: "复制失败",
  roomTitle: "共享谜题",
  roomWaiting: "还没有人入座。player 坐下之后才会发牌。",
  roomClaim: "坐下解题",
  roomYouSolve: "你正在解这盘。",
  roomWatching: (name) => `正在看 ${name}`,
  roomSolved: (steps) => `已解开，共用 ${steps} 步。`,
  roomClosed: "这个房间已关闭。",
  roomBack: "返回本机游戏",
  roomCode: (code) => `房间 ${code}`,
  roomConnecting: "正在连接…",
  roomReconnecting: "网络中断，正在重连…",
  roomSpectatorHint: "你在旁观。滑动来自已入座的那一位。",
  copyLink: "复制分享链接",
  linkCopied: "链接已复制",
  spectatorsLabel: "旁观",
  spectatorsEmpty: "还没有人旁观",
  staySpectating: "进房默认旁观，入座后才解题。",
  rulesTitle: "本局规则",
  rulesFrozen: "建房后冻结",
  seatPlayer: "解题",
  seatEmpty: "空位",
};
