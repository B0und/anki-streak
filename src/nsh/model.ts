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
};

export type WidgetSample = {
  snapshot: string;
  width: number;
  height: number;
  mood: 'live' | 'waiting' | 'happy';
};

export type Row = (
  | { kind: 'text'; text: string; tone?: 'muted' | 'accent' }
  | { kind: 'button'; button: Button }
  | { kind: 'choices'; options: Button[] }
  | { kind: 'switch'; label: string; checked: boolean }
  | { kind: 'input'; label: string; value: string; maxLength: number; numeric?: boolean; disabled?: boolean; blur?: string }
  | { kind: 'slider'; label: string; value: number }
  | { kind: 'hero'; portrait: string; value?: string; label?: string }
  | { kind: 'metrics'; stats: { label: string; value: string; detail: string }[] }
  | { kind: 'heatmap'; weeks: string; rows: { label: string; cells: { color: string; today: boolean }[] }[] }
  | { kind: 'progress'; label: string; detail: string; fraction?: number }
  | { kind: 'widget'; sample: WidgetSample; maxHeight: number }
) & { id: string };

export type Section = { id: string; title?: string; detail?: string; card?: boolean; rows: Row[] };
export type Page = {
  id: string;
  title: string;
  sections: Section[];
  back?: Button;
};

export type ShellModel = {
  colors: Colors;
  page: Page;
  tabs: Button[];
  notice?: string;
};
