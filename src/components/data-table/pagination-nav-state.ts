/** Pure helpers for Previous/Next disable rules (shared by UI + tests). */
export function paginationNavState(page: number, totalPages: number) {
  const safeTotalPages = Math.max(1, totalPages);
  return {
    prevDisabled: page <= 1,
    nextDisabled: page >= safeTotalPages,
    safeTotalPages,
  };
}
