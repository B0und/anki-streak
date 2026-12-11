import type { Achievement } from '../studyProgress';
import type { iconPaths } from '../../native-shell/iconPaths';

export type IconName = keyof typeof iconPaths;

export type Colors = {
  background: string;
  surface: string;
  text: string;
  muted: string;
  line: string;
  accent: string;
  onAccent: string;
  hero: string;
  subtle: string;
};

export type Button = {
  id: string;
  label: string;
  detail?: string;
  portrait?: string;
  primary?: boolean;
  disabled?: boolean;
  selected?: boolean;
  appearance?: 'review' | 'character' | 'theme' | 'link' | 'option' | 'award' | 'add' | 'icon' | 'google' | 'quiet';
  icon?: IconName;
  badge?: boolean;
  stampInk?: string;
  portraitBackground?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  selectedLabel?: string;
  mode?: 'light' | 'dark';
};

export type WidgetSample = {
  snapshot: string;
  width: number;
  height: number;
  mood: 'live' | 'waiting' | 'happy';
};

export type Row = (
  | { kind: 'text'; text: string; tone?: 'muted' | 'accent'; emphasis?: 'intro'; icon?: IconName }
  | { kind: 'button'; button: Button }
  | { kind: 'choices'; options: Button[]; trailing?: Button }
  | { kind: 'switch'; label: string; checked: boolean; icon?: IconName }
  | { kind: 'input'; label: string; value: string; maxLength: number; numeric?: boolean; disabled?: boolean; blur?: string }
  | { kind: 'slider'; label: string; value: number }
  | { kind: 'hero'; portrait: string; value?: string; label?: string; aspect?: number; icon?: IconName }
  | { kind: 'metrics'; stats: { label: string; value: string; detail: string }[] }
  | { kind: 'heatmap'; weeks: string; legend: { less: string; more: string; colors: readonly string[] }; rows: { label: string; cells: { color: string; today: boolean }[] }[] }
  | { kind: 'progress'; label: string; detail: string; fraction?: number; icon?: IconName; done?: boolean }
  | { kind: 'score'; name: string; rank?: number; rankLabel?: string; mine?: boolean; updated?: string; streak?: string }
  | { kind: 'labeledAction'; label: string; control: Button }
  | { kind: 'update'; status: string; control: Button }
  | { kind: 'decks'; title: string; detail: string; options: Button[]; status?: string; reload: Button }
  | { kind: 'widget'; sample: WidgetSample; maxHeight: number; square: boolean; framed?: boolean }
) & { id: string };

export type Section = {
  id: string;
  title?: string;
  detail?: string;
  card?: boolean;
  rows: Row[];
  style?: 'settings' | 'quests' | 'awards' | 'layout' | 'onboarding' | 'sign-in';
  icon?: IconName;
  action?: Button;
};
export type Page = {
  id: string;
  title: string;
  sections: Section[];
  back?: Button;
  toolbar?: Extract<Row, { kind: 'choices' }>;
  refresh?: Button;
  onboarding?: { step: number; label: string; skip: Button };
};

export type Award = { id: Achievement; name: string; label: string; detail: string; additional?: string; dismiss: Button };

export type UpdatePrompt = { title: string; rows: Row[]; dismiss: Button };

export type ShellModel = {
  colors: Colors;
  page: Page;
  tabs: Button[];
  notice?: string;
  award?: Award;
  updatePrompt?: UpdatePrompt;
};
