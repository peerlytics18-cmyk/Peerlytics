// PEER-57: the first-time tour, on the emulators, with tour_enabled on. It has its own config
// because the screenshot suite (playwright.visual.config.js) keeps the flag off, so the tour
// never covers the screens those tests use. Run with `npm run test:tour`.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e/tour',
  workers: 1,
  timeout: 120_000,
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], baseURL: 'http://127.0.0.1:3300' },
  webServer: [
    {
      command: 'npx vite --port 3300 --strictPort --host 127.0.0.1',
      url: 'http://127.0.0.1:3300',
      env: {
        VITE_USE_EMULATORS: 'true',
        VITE_FIREBASE_API_KEY: 'demo-key',
        VITE_FIREBASE_AUTH_DOMAIN: 'demo-peerlytics.firebaseapp.com',
        VITE_FIREBASE_PROJECT_ID: 'demo-peerlytics',
        VITE_FIREBASE_STORAGE_BUCKET: 'demo-peerlytics.appspot.com',
        VITE_FIREBASE_MESSAGING_SENDER_ID: '0',
        VITE_FIREBASE_APP_ID: 'demo-app',
        // No API runs for this check; the screens it opens don't need it.
        VITE_API_URL: 'http://127.0.0.1:5399',
        VITE_COLLAB_URL: '',
        VITE_FLAG_TOUR_ENABLED: 'true',
        BROWSER: 'none',
      },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
