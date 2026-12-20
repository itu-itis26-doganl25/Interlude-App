// The effects are soft and blurry, so they render at a small size and are scaled up:
// a full-screen retina canvas (about 3 million pixels) used hundreds of MB of GPU memory.
export const SHADER_BUDGET = { minPixelRatio: 0.5, maxPixelCount: 480_000 } as const;
