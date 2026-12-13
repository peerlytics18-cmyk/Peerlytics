import { useState, useEffect, useCallback } from 'react';
import { isDarkTheme, readTheme } from '../utils/theme';

const STORAGE_KEY = 'peerlytics-theme';
const CHANGED = 'peerlytics:theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

const stored = () => {
  try {
    return readTheme(localStorage.getItem(STORAGE_KEY));
  } catch {
    return 'light';
  }
};
const deviceDark = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.(DARK_QUERY).matches);

/**
 * The theme (light, dark or system) shared by every screen: a change in one place, for example
 * the editor's sun/moon button or the profile settings, shows everywhere at once.
 */
export function useThemePreference() {
  const [theme, setThemeState] = useState(stored);
  const [deviceIsDark, setDeviceIsDark] = useState(deviceDark);

  useEffect(() => {
    const sync = () => setThemeState(stored());
    const media = window.matchMedia?.(DARK_QUERY);
    const onDevice = () => setDeviceIsDark(Boolean(media?.matches));
    window.addEventListener(CHANGED, sync);
    window.addEventListener('storage', sync); // other tabs
    media?.addEventListener?.('change', onDevice);
    return () => {
      window.removeEventListener(CHANGED, sync);
      window.removeEventListener('storage', sync);
      media?.removeEventListener?.('change', onDevice);
    };
  }, []);

  const setTheme = useCallback((next) => {
    const value = readTheme(next);
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch {
      /* private mode: this page still changes */
    }
    setThemeState(value);
    window.dispatchEvent(new Event(CHANGED));
  }, []);

  const darkMode = isDarkTheme(theme, deviceIsDark);
  const setDarkMode = useCallback((dark) => setTheme(dark ? 'dark' : 'light'), [setTheme]);
  const toggleTheme = useCallback(() => setTheme(darkMode ? 'light' : 'dark'), [setTheme, darkMode]);

  return { theme, setTheme, darkMode, setDarkMode, toggleTheme };
}
