// Colour themes (glass UI). The choice is stored on this device and set as data-theme on <html>;
// the palettes themselves live in styles/global.css.

export const THEMES = [
  { id: 'midnight', name: 'Midnight', hint: 'Dark, with warm and violet light', swatch: ['#07080c', '#9b86e0', '#ff6a3d'] },
  { id: 'daylight', name: 'Daylight', hint: 'Light paper and ink', swatch: ['#f6f3ee', '#6c56d9', '#ff9669'] },
  { id: 'jade', name: 'Jade', hint: 'Deep green with pale gold', swatch: ['#050c0a', '#4fc196', '#e6d6a0'] },
  { id: 'blossom', name: 'Cherry blossom', hint: 'Soft pink and plum', swatch: ['#fcf2f5', '#d4577f', '#8a5cc0'] },
  { id: 'lavender', name: 'Lavender', hint: 'Lilac and soft purple', swatch: ['#f4f0fc', '#8460d6', '#c478c8'] },
  { id: 'lotus', name: 'Lotus', hint: 'Pond green and lotus pink', swatch: ['#060f0c', '#f07aa8', '#95dfa0'] },
  { id: 'amethyst', name: 'Amethyst', hint: 'Dark violet crystal, glittery', swatch: ['#0a0612', '#b07cff', '#ff9de6'] },
  { id: 'ocean', name: 'Ocean', hint: 'Midnight blue and sea glass', swatch: ['#040912', '#4f8ff0', '#80e0e0'] },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];

const KEY = 'interlude:theme';
const DEFAULT: ThemeId = 'midnight';

function isTheme(value: unknown): value is ThemeId {
  return THEMES.some((theme) => theme.id === value);
}

export function storedTheme(): ThemeId {
  try {
    const value = localStorage.getItem(KEY);
    return isTheme(value) ? value : DEFAULT;
  } catch {
    return DEFAULT; // storage blocked: the default theme
  }
}

export function applyTheme(theme: ThemeId) {
  const root = document.documentElement;
  if (theme === DEFAULT) delete root.dataset.theme;
  else root.dataset.theme = theme;
}

export function saveTheme(theme: ThemeId) {
  applyTheme(theme);
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Not stored; it still applies until the page reloads.
  }
}

// Effects: optional decoration over the background, set as data-effect on <html>.
export const EFFECTS = [
  { id: 'none', name: 'None', hint: 'Just the theme' },
  { id: 'glitter', name: 'Glitter', hint: 'Tiny twinkling sparkles' },
  { id: 'aurora', name: 'Aurora', hint: 'Slow ribbons of colour' },
  { id: 'shimmer', name: 'Shimmer', hint: 'A band of light sweeps by' },
  { id: 'prism', name: 'Prism', hint: 'Iridescent glass surfaces' },
] as const;

export type EffectId = (typeof EFFECTS)[number]['id'];

const EFFECT_KEY = 'interlude:effect';

export function storedEffect(): EffectId {
  try {
    const value = localStorage.getItem(EFFECT_KEY);
    return EFFECTS.some((effect) => effect.id === value) ? (value as EffectId) : 'none';
  } catch {
    return 'none';
  }
}

export function applyEffect(effect: EffectId) {
  const root = document.documentElement;
  if (effect === 'none') delete root.dataset.effect;
  else root.dataset.effect = effect;
}

export function saveEffect(effect: EffectId) {
  applyEffect(effect);
  try {
    localStorage.setItem(EFFECT_KEY, effect);
  } catch {
    // Not stored; it still applies until the page reloads.
  }
}
