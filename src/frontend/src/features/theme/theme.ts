// Colour themes (glass UI). The choice is stored on this device and set as data-theme on <html>;
// the palettes themselves live in styles/global.css.

export const THEMES = [
  { id: 'midnight', name: 'Midnight', swatch: ['#07080c', '#9b86e0', '#ff6a3d', '#f5f5f7'] },
  { id: 'daylight', name: 'Daylight', swatch: ['#f6f3ee', '#6c56d9', '#ff9669', '#18151f'] },
  { id: 'jade', name: 'Jade', swatch: ['#050c0a', '#4fc196', '#e6d6a0', '#eefaf4'] },
  { id: 'blossom', name: 'Cherry blossom', swatch: ['#fcf2f5', '#d4577f', '#8a5cc0', '#3a1525'] },
  { id: 'lavender', name: 'Lavender', swatch: ['#f4f0fc', '#8460d6', '#c478c8', '#261a40'] },
  { id: 'lotus', name: 'Lotus', swatch: ['#060f0c', '#f07aa8', '#95dfa0', '#f2fbf5'] },
  { id: 'amethyst', name: 'Amethyst', swatch: ['#0a0612', '#b07cff', '#ff9de6', '#f6f0ff'] },
  { id: 'ocean', name: 'Ocean', swatch: ['#040912', '#4f8ff0', '#80e0e0', '#eef6ff'] },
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

/** Lets the background effect re-read the theme's colours. */
const CHANGE = 'interlude:appearance';
export function onAppearanceChange(listener: () => void) {
  window.addEventListener(CHANGE, listener);
  return () => window.removeEventListener(CHANGE, listener);
}
function announce() {
  window.dispatchEvent(new Event(CHANGE));
}

export function saveTheme(theme: ThemeId) {
  applyTheme(theme);
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Not stored; it still applies until the page reloads.
  }
  announce(); // after storing: listeners read the stored value
}

// Effects: optional decoration over the background, set as data-effect on <html>.
export const EFFECTS = [
  { id: 'none', name: 'Off' },
  { id: 'shimmer', name: 'Shimmer' },
  { id: 'aurora', name: 'Aurora' },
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
  announce(); // after storing: listeners read the stored value
}
