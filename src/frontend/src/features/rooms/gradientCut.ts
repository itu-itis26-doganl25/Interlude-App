/** One of five tints of light (global .grad-cut-N), picked by id so a room or cover keeps its colour. */
export const gradientFor = (id: number) => `grad-cut-${Math.abs(id) % 5}`;
