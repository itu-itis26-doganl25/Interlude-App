import { useState } from 'react';
import { EFFECTS, THEMES, saveEffect, saveTheme, storedEffect, storedTheme } from './theme';
import type { EffectId, ThemeId } from './theme';
import './theme.css';

/** Settings → Appearance: a colour theme and an optional background effect, applied at once. */
export function ThemePicker() {
  const [theme, setTheme] = useState<ThemeId>(storedTheme);
  const [effect, setEffect] = useState<EffectId>(storedEffect);

  function pickEffect(id: EffectId) {
    setEffect(id);
    saveEffect(id);
  }

  function pickTheme(id: ThemeId) {
    setTheme(id);
    saveTheme(id);
    // Amethyst is meant to sparkle: turn glitter on unless another effect was chosen.
    if (id === 'amethyst' && effect === 'none') pickEffect('glitter');
  }

  return (
    <div className="theme-settings">
      <fieldset className="theme-picker">
        <legend className="sr-only">Colour theme</legend>
        {THEMES.map(({ id, name, hint, swatch }) => (
          <label key={id} className="theme-option">
            <input type="radio" name="theme" value={id} checked={theme === id} onChange={() => pickTheme(id)} />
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

      <fieldset className="effect-picker">
        <legend>Effects</legend>
        {EFFECTS.map(({ id, name, hint }) => (
          <label key={id} className="effect-option" title={hint}>
            <input type="radio" name="effect" value={id} checked={effect === id} onChange={() => pickEffect(id)} />
            <span className={`effect-dot effect-dot-${id}`} aria-hidden="true" />
            <span className="effect-option-text">
              <strong>{name}</strong>
              <small>{hint}</small>
            </span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}
