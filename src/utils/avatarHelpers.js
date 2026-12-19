/**
 * Generate user avatar initials from name
 */
export function getInitials(name) {
  if (!name || typeof name !== 'string') return 'U';
  return name
    .split(' ')
    .slice(0, 2)
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

/**
 * Generate deterministic color from initials
 */
export function getAvatarColor(initials) {
  // PEER-61: every colour keeps white initials at 4.5:1 or more (WCAG AA).
  const colors = [
    '#13795F', // Peerlytics green
    '#1f6fb2', // Blue
    '#c0392b', // Red
    '#a15c00', // Orange
    '#8e44ad', // Purple
    '#1d6fa5', // Sky blue
    '#1e7a46', // Green
    '#b3541e', // Dark orange
  ];
  const hash = initials
    .split('')
    .reduce((acc, char) => acc + char.charCodeAt(0), 0);
  return colors[hash % colors.length];
}
