/** Return the next enabled menu item for a navigation key. */
export function menuIndex(key, current, count) {
  if (count <= 0) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key === 'ArrowDown') return (current + 1 + count) % count;
  if (key === 'ArrowUp') return (current < 0 ? count - 1 : (current - 1 + count) % count);
  return -1;
}
