/** The current theme's colours, read from the CSS tokens in global.css. */
export function themeColours() {
  const style = getComputedStyle(document.documentElement);
  const get = (name: string) => style.getPropertyValue(name).trim();
  const triplet = (name: string) => `rgb(${get(name).split(/\s+/).join(', ')})`;
  return {
    ground: get('--ink-0'),
    tint: get('--tint'),
    tintLight: get('--tint-light'),
    tint2: get('--tint2'),
    tintDim: get('--tint-dim'),
    glitter: get('--glitter-rgb').startsWith('var') ? triplet('--fg-rgb') : triplet('--glitter-rgb'),
  };
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
