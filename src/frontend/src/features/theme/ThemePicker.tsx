import { useEffect, useState } from 'react';
import { preloadEffects } from './effects/load';
import type { CSSProperties } from 'react';
import { EFFECTS, THEMES, saveEffect, saveTheme, storedEffect, storedTheme } from './theme';
import type { EffectId, ThemeId } from './theme';
import './theme.css';

/** Settings → Appearance: colour theme and background effect, applied at once. */
export function ThemePicker() {
  const [theme, setTheme] = useState<ThemeId>(storedTheme);
  const [effect, setEffect] = useState<EffectId>(storedEffect);

  useEffect(preloadEffects, []);

  function pickEffect(id: EffectId) {
    setEffect(id);
    saveEffect(id);
  }

  function pickTheme(id: ThemeId) {
    setTheme(id);
    saveTheme(id);
  }

  return (
    <div className="appearance">
      <fieldset className="theme-grid">
        <legend>Theme</legend>
        {THEMES.map(({ id, name, swatch: [ground, tint, tint2, ink] }) => (
          <label key={id} className="theme-tile">
            <input type="radio" name="theme" value={id} checked={theme === id} onChange={() => pickTheme(id)} />
            {/* A tiny picture of the app in this theme: a line of text, a button and a dot. */}
            <span
              className="theme-preview"
              aria-hidden="true"
              style={{ '--p-ground': ground, '--p-tint': tint, '--p-tint2': tint2, '--p-ink': ink } as CSSProperties}
            >
              <i /><i /><i />
            </span>
            <span className="theme-name">{name}</span>
          </label>
        ))}
      </fieldset>

      <fieldset className="effect-switch">
        <legend>Background</legend>
        <div className="effect-segments">
          {EFFECTS.map(({ id, name }) => (
            <label key={id} className="effect-segment">
              <input type="radio" name="effect" value={id} checked={effect === id} onChange={() => pickEffect(id)} />
              <span>{name}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
