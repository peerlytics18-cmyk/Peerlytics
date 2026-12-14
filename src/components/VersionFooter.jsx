import React from 'react';
import { appVersion } from '../utils/appVersion';

const VERSION = appVersion(import.meta.env);

const BASE = import.meta.env.BASE_URL || '/';
const link = { color: 'inherit', pointerEvents: 'auto', textDecoration: 'underline' };

/**
 * A small fixed line on every page: About and Privacy (PEER-38), and the version, so deploy
 * screenshots show the live build. Outside the router, so plain links.
 */
export default function VersionFooter() {
  return (
    <footer
      data-testid="app-version"
      aria-label="About, privacy and app version"
      style={{
        position: 'fixed',
        right: 8,
        bottom: 4,
        zIndex: 1,
        fontSize: 11,
        color: 'rgba(100, 116, 139, 0.85)',
        pointerEvents: 'none',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <a href={`${BASE}about`} style={link}>About</a>
      {' · '}
      <a href={`${BASE}privacy`} style={link}>Privacy</a>
      {' · '}
      <span data-testid="app-version-text">Version {VERSION}</span>
    </footer>
  );
}
