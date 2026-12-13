export type Activity = {
  kind: string;
  streak?: number;
  streakPending?: boolean;
  today?: number;
  newToday?: number;
  dueReviews?: number;
  queueCleared?: boolean;
  activeExclusions?: string[];
  dailyReviewed?: number;
  dailyLearned?: number;
  history?: { counts: number[]; todayRow: number };
};
export type Preferences = Record<string, string>;
export type Bounds = { width: number; height: number; size: 'compact' | 'tall'; id: number };
export type Snapshot = {
  sizes?: Bounds[];
  notificationsAllowed?: boolean;
  lastCheck?: string;
  prefs: Omit<Preferences, 'excluded'> & { excluded?: string[] };
  activity: Activity;
  dark: boolean;
  ru: boolean;
  signedIn: boolean;
  onboard: boolean;
  invite?: string;
};
export type Friend = { id: string; name: string; report?: { streak: number; observedAt: number } };
export type Board = { me?: Friend; friends: Friend[]; asOf: number };
export type Goals = { reviewTarget: string; newTarget: string };
export type State = {
  goals?: Goals;
  undo?: Goals;
  returnTo?: string;
  discardTo?: string;
  search?: string;
  sheet?: string;
  streakDraft?: string;
  update?: { version: string; size: number; notes?: string };
  prompt?: boolean;
  stagedBuild?: number;
  apkStatus?: string;
  checking?: boolean;
  updating?: boolean;
  progress?: number;
  ready?: boolean;
  retry?: boolean;
  sizes: Bounds[];
  widgetId?: number;
  notificationsAllowed?: boolean;
  lastCheck?: string;
  refreshing?: boolean;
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
  preview: string;
  draft: string;
  decks: { id: string; name: string }[];
  excluded: string[];
  celebrate: boolean;
  confirm: string;
  step: number;
};
export type Change = Partial<State>;
export const initial: State = {
  sizes: [],
  page: 'today',
  prefs: {},
  activity: { kind: 'loading' },
  dark: false,
  ru: false,
  signedIn: false,
  size: 'compact',
  flip: false,
  award: '',
  channel: 'beta',
  status: '',
  busy: false,
  code: '',
  preview: '',
  draft: '',
  decks: [],
  excluded: [],
  celebrate: false,
  confirm: '',
  step: 0,
};
