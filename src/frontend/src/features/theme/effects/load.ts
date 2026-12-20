// The effect modules, loaded on demand so their libraries stay out of the main bundle.
export const loadShimmer = () => import('./Shimmer');
export const loadAurora = () => import('./Aurora');

/** Fetch every effect ahead of time (the Appearance settings call this), so switching is instant. */
export function preloadEffects() {
  void loadShimmer();
  void loadAurora();
}
