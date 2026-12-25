import { effect, setTheme, type Theme } from 'nsh';
import { palettes } from './generated/data';
import { character } from './store';

type PaletteId = keyof typeof palettes;
type AppPalette = (typeof palettes)[PaletteId]['app']['light'];

const radii = {
  radius: '12px',
  'radius-small': '10px',
  'radius-card': '16px',
  'radius-panel': '20px',
  'radius-sheet': '24px',
} as const;

const staticLight = {
  destructive: '#B3261E',
  'destructive-foreground': '#FFFFFF',
  'reward-ink': '#9F2D26',
  scrim: '#00000099',
  'category-purple': '#6040A0',
  'category-blue': '#24669A',
  'category-rose': '#923954',
  'category-amber': '#8B5500',
  'category-teal': '#006C60',
} as const;

const staticDark = {
  destructive: '#FFB4AB',
  'destructive-foreground': '#690005',
  'reward-ink': '#FF927D',
  scrim: '#00000099',
  'category-purple': '#CEBFFF',
  'category-blue': '#9BD3FF',
  'category-rose': '#FFC0CA',
  'category-amber': '#FFD579',
  'category-teal': '#8EF0DC',
} as const;

function semantic(palette: AppPalette) {
  return {
    background: palette.background,
    foreground: palette.text,
    card: palette.surface,
    'card-foreground': palette.text,
    popover: palette.surface,
    'popover-foreground': palette.text,
    primary: palette.accent,
    'primary-foreground': palette.onAccent,
    secondary: palette.subtle,
    'secondary-foreground': palette.text,
    muted: palette.subtle,
    'muted-foreground': palette.muted,
    accent: palette.subtle,
    'accent-foreground': palette.text,
    border: palette.line,
    input: palette.line,
    ring: palette.accent,
    hero: palette.hero,
  };
}

function appTheme(id: PaletteId): Theme {
  const palette = palettes[id].app;
  return {
    cssVars: {
      theme: radii,
      light: { ...semantic(palette.light), ...staticLight },
      dark: { ...semantic(palette.dark), ...staticDark },
    },
  };
}

let active: PaletteId | undefined;

/** Applies the active character palette as the app theme tokens. */
function syncTheme(id: PaletteId) {
  if (id === active) return;
  setTheme(appTheme(id));
  active = id;
}

/** Keeps theme token classes and token() reads in step with the chosen character. */
export function useAppTheme() {
  effect(() => {
    syncTheme(character().palette);
  });
}
