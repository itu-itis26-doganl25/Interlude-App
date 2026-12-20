import { GodRays } from '@paper-design/shaders-react';
import { reducedMotion, themeColours } from './colours';
import { SHADER_BUDGET } from './budget';

/** Shimmer: soft rays of the theme's light turning slowly behind the glass (Paper shaders). */
export default function Shimmer() {
  const c = themeColours();
  return (
    <GodRays
      className="fx-layer-shader"
      style={{ ['--fx-opacity' as string]: 0.22 }}
      {...SHADER_BUDGET}
      colorBack="#00000000"
      colorBloom={c.tintLight}
      colors={[c.tint, c.tint2, c.glitter]}
      density={0.18}
      spotty={0.25}
      midSize={0.2}
      midIntensity={0.3}
      intensity={0.35}
      bloom={0.2}
      speed={reducedMotion() ? 0 : 0.25}
      offsetY={-0.9}
    />
  );
}
