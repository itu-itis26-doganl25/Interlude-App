/** Parallel requests the app sends at most when it has to ask one by one. */
export const REQUEST_LIMIT = 6;

/** Like Promise.all over `map`, with at most `limit` running; the order is kept. */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  map: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await map(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
