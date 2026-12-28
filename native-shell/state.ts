import type { CustomCharacter } from '../src/agentProtocol';
import type { friendsBoard } from '../src/friendsProtocol';
export type Activity = {
  kind: string;
  streak?: number;
  today?: number;
  newToday?: number;
  dueReviews?: number;
  queueCleared?: boolean;
  progress?: { awards: readonly string[]; completed: number; remaining: number; interval: number };
  activeExclusions?: string[];
  dailyReviewed?: number;
  dailyLearned?: number;
  clock?: { at: number; offset: number };
  history?: { counts: number[]; todayRow: number };
  rewardDay?: string;
};
export type Preferences = Record<string, string>;
export type Bounds = { width: number; height: number; size: 'compact' | 'tall'; id: number };
export type Snapshot = {
  customCharacters?: CustomCharacter[];
  updateRestart?: boolean;
  sizes?: Bounds[];
  notificationsAllowed?: boolean;
  accessibilityEnabled?: boolean;
  accessibilityConnected?: boolean;
  apiLevel?: number;
  lastCheck?: string;
  pendingCelebration?: string;
  prefs: Preferences;
  excluded?: string[];
  activity: Activity;
  dark: boolean;
  ru: boolean;
  signedIn: boolean;
  firstInstall: number;
  lastUpdate: number;
};
export type Board = typeof friendsBoard.Type;
export type Friend = Board['friends'][number];
export type Goals = { reviewTarget: string; newTarget: string };
export type DownloadSample = { received: number; size: number; speed: number };
type ApkStatus =
  | 'checking' | 'checkFailed' | 'upToDate' | 'noBeta' | 'noStable'
  | 'downloading' | 'verifyingUpdate' | 'prepared' | 'permission' | 'downloaded' | 'updateFailed'
  | DownloadSample;
export type State = {
  foreground: boolean;
  connected?: boolean;
  goals?: Goals;
  undo?: Goals;
  returnTo?: string;
  discardTo?: string;
  search?: string;
  sheet?: string;
  streakDraft?: string;
  update?: { version: string; size?: number; notes?: string; url?: string; canInstall?: boolean };
  prompt?: boolean;
  stagedBuild?: number;
  restartPrompt?: boolean;
  restarting?: boolean;
  downloadingBuild?: number;
  otaFailure?: 'check' | 'download';
  apkStatus?: ApkStatus;
  checking?: boolean;
  updating?: boolean;
  progress?: number;
  ready?: boolean;
  retry?: boolean;
  sizes: Bounds[];
  widgetId?: number;
  notificationsAllowed?: boolean;
  accessibilityEnabled?: boolean;
  accessibilityConnected?: boolean;
  apiLevel?: number;
  accessibilityPrompt?: boolean;
  accessibilityPrompted?: boolean;
  refreshStep?: 1 | 2 | 3;
  refreshReturn?: string;
  lastCheck?: string;
  refreshing?: boolean;
  selectedStudyDay?: number;
  savedHome?: Activity;
  checkingStudy?: boolean;
  syncStatus?: string;
  deckStatus?: string;
  link?: string;
  extraAwards?: number;
  page: string;
  prefs: Preferences;
  activity: Activity;
  dark: boolean;
  ru: boolean;
  signedIn: boolean;
  size: 'compact' | 'tall';
  flip: boolean;
  award: string;
  channel: 'beta' | 'stable';
  status: string;
  busy: boolean;
  board?: Board;
  code: string;
  draft?: string;
  socialStatus?: string;
  decks: { id: string; name: string }[];
  excluded: string[];
  celebrate: boolean;
  confirm?: { kind: 'delete' } | { kind: 'remove' | 'accept'; id: string; name: string };
  step: number;
};
export type Change = Partial<State>;
export const initialState = (channel: State['channel']): State => ({
  sizes: [],
  page: 'home',
  prefs: {},
  activity: { kind: 'loading' },
  dark: false,
  ru: false,
  signedIn: false,
  size: 'compact',
  flip: false,
  award: '',
  channel,
  status: '',
  foreground: true,
  busy: false,
  code: '',
  decks: [],
  excluded: [],
  celebrate: false,
  step: 0,
});
