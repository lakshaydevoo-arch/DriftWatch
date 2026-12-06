/** Paging in URLs: pages are counted from 1 for people (the API counts from 0). */

/** `?page=` as a 1-based page number; anything that is not a positive integer is page 1. */
export function pageFromSearch(value: string | null): number {
  if (value === null || !/^\d+$/.test(value)) {
    return 1;
  }
  const page = Number(value);
  return page >= 1 ? page : 1;
}
