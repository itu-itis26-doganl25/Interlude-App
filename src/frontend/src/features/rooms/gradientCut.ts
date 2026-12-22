/** One of five tints of light (global .grad-cut-N), picked by id so a room or cover keeps its colour. */
export const gradientFor = (id: number) => `grad-cut-${Math.abs(id) % 5}`;

/** Classes for a missing cover: the same tinted glass as the home page, picked by id. */
export const coverPlaceholderClass = (id: number | undefined) => `cover-empty ${gradientFor(id ?? 0)}`;
