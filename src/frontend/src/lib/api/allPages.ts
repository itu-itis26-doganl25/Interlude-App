// Every item of a paginated endpoint, for lists that are shown without page buttons.

interface NumberedPage<T> {
  next: string | null;
  results: T[];
}

/** The most items the API gives per page. */
export const MAX_PAGE_SIZE = 100;

/** Asks for page after page until there is no next one; an item is never listed twice. */
export async function allPages<T extends { id: number }>(
  fetchPage: (page: number) => Promise<NumberedPage<T>>,
): Promise<T[]> {
  const items = new Map<number, T>();
  for (let page = 1; ; page += 1) {
    const { next, results } = await fetchPage(page);
    for (const item of results) if (!items.has(item.id)) items.set(item.id, item);
    if (!next || results.length === 0) return [...items.values()];
  }
}
