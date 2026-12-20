import { useState } from 'react';
import { THEMES, saveTheme, storedTheme } from './theme';
import type { ThemeId } from './theme';
import './theme.css';

/** Settings → Appearance: one radio card per palette, applied at once. */
export function ThemePicker() {
  const [theme, setTheme] = useState<ThemeId>(storedTheme);

  return (
    <fieldset className="theme-picker">
      <legend className="sr-only">Colour theme</legend>
      {THEMES.map(({ id, name, hint, swatch }) => (
        <label key={id} className="theme-option">
          <input
            type="radio"
            name="theme"
            value={id}
            checked={theme === id}
            onChange={() => {
              setTheme(id);
              saveTheme(id);
            }}
          />
          <span
            className="theme-swatch"
            aria-hidden="true"
            style={{ background: `radial-gradient(circle at 75% 25%, ${swatch[2]} 0 18%, transparent 19%), radial-gradient(circle at 30% 70%, ${swatch[1]} 0 26%, transparent 27%), ${swatch[0]}` }}
          />
          <span className="theme-option-text">
            <strong>{name}</strong>
            <small>{hint}</small>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
