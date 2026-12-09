export interface UserStats {
  reviewed: number;
  correct: number;
  selfChecked: number;
  sessions: number;
  cards: number;
  words: number;
  timeMs: number;
  perfect: number;
}

export interface KanaStat {
  s: number;
  c: number;
}

export interface HistoryItem {
  at: number;
  date: string;
  mode: 'flashcards' | 'challenge';
  label: string;
  challengeId: string | null;
  total: number;
  correct: number;
  durationMs: number;
  score: number;
  xp?: number;
}

export interface User {
  id: string;
  email: string;
  username: string;
  displayName: string;
  bio: string;
  avatar: string | null;
  dailyGoal: number;
  onBoard: boolean;
  palette: string | null;
  role: 'student' | 'teacher';
  isAdmin: boolean;
  createdAt: number;
  xp: number;
  stats: UserStats;
  kanaStats: Record<string, KanaStat>;
  best: Record<string, number>;
  activity: Record<string, number>;
  history: HistoryItem[];
}

export interface SessionRun {
  id: string;
  items: string[];
  mode: string;
  label: string;
}

export interface AnswerResult {
  ok: boolean;
  pts: number;
  score: number;
  combo: number;
  counted: boolean;
}

export interface FinishResult {
  user: User;
  xpGain: number;
  newBest: boolean;
  score: number;
  correct: number;
  total: number;
  bestCombo: number;
}

export interface LeaderboardRow {
  username: string;
  name: string;
  avatar: string | null;
  xp: number;
  pts: number;
  rank: number;
  me: boolean;
}

export interface LeaderboardData {
  period: 'week' | 'all';
  players: number;
  top: LeaderboardRow[];
  me: { rank: number; pts: number } | null;
  hidden: boolean;
}

export interface ChatReaction {
  uid: string;
  emoji: string;
  name?: string;
}

export interface ChatMessage {
  id: number | string;
  uid: string;
  username: string;
  name: string;
  avatar: string | null;
  body: string;
  at: number;
  reply: { id: number | string; name: string; body: string } | null;
  reactions: ChatReaction[];
}

export interface FlashcardConfig {
  script: 'hiragana' | 'katakana' | 'both';
  dakuten: boolean;
  handakuten: boolean;
  yoon: boolean;
  timer: number;
  count: number;
  mode: 'type' | 'flip';
}

export interface KanjiConfig {
  cats: string[];
  mode: 'type' | 'meaning' | 'flip';
  timer: number;
  count: number;
}

export interface WriteConfig {
  script: 'hiragana' | 'katakana' | 'kanji';
  set: 'basic' | 'all';
  mode: 'trace' | 'memory';
  order: 'order' | 'shuffle';
  count: number;
}
