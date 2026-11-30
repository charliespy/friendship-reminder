/**
 * Who takes the place of rows being removed from a list, for focus to go to: the first row after
 * them that stays, else the last one before them. `null` when none stay.
 */
export function successor<T extends { id: number }>(list: readonly T[], removed: readonly number[]): number | null {
  const first = list.findIndex((r) => removed.includes(r.id));
  const stays = (r: T) => !removed.includes(r.id);
  return (list.slice(first).find(stays) ?? list.slice(0, first).findLast(stays))?.id ?? null;
}
