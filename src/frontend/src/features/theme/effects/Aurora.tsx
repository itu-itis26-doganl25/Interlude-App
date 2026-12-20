import { MeshGradient } from '@paper-design/shaders-react';
import { reducedMotion, themeColours } from './colours';
import { SHADER_BUDGET } from './budget';

/** Aurora: a slow-moving mesh of the theme's colours (Paper shaders). */
export default function Aurora() {
  const c = themeColours();
  return (
    <MeshGradient
      className="fx-layer-shader"
      style={{ ['--fx-opacity' as string]: 0.4 }}
      {...SHADER_BUDGET}
      colors={[c.ground, c.tintDim, c.tint, c.tint2]}
      distortion={0.8}
      swirl={0.35}
      grainOverlay={0.04}
      speed={reducedMotion() ? 0 : 0.18}
    />
  );
}
