// Light, dark, or whatever the device uses. Kept in localStorage 'peerlytics-theme' (the
// value older versions stored, 'light' or 'dark', still reads the same) and, once signed in,
// in the profile (users/{uid}.theme) so it follows the person to other devices.
export const THEMES = ['light', 'dark', 'system'];
export const THEME_LABELS = { light: 'Light', dark: 'Dark', system: 'Same as this device' };

/** A stored value as a theme; anything else is light. */
export function readTheme(value) {
  return THEMES.includes(value) ? value : 'light';
}

/** Is the screen dark for this theme, given whether the device prefers dark? */
export function isDarkTheme(theme, deviceDark = false) {
  return theme === 'dark' || (theme === 'system' && deviceDark === true);
}
