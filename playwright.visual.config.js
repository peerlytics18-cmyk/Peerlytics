// Screenshot check against the Firebase emulators (e2e/visual). Run it with
// `npm run test:visual`, which starts the emulators and writes the test accounts first.
// The website and the API run on their own ports (3100, 5055) so a running dev setup or
// Docker stack on 3000/5000 is left alone.
import { defineConfig, devices } from '@playwright/test';

// live.spec.js: VISUAL_LIVE=true turns on live editing (needs `cd collab && npm ci`). It runs
// inside the API at /collab, as on Render (backend/src/collab/attach.js).
const LIVE = process.env.VISUAL_LIVE === 'true';

// VISUAL_AI=false shows the app while AI checking is switched off.
const AI = String(process.env.VISUAL_AI !== 'false');

const emulatorEnv = {
  VITE_USE_EMULATORS: 'true',
  VITE_FIREBASE_API_KEY: 'demo-key',
  VITE_FIREBASE_AUTH_DOMAIN: 'demo-peerlytics.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'demo-peerlytics',
  VITE_FIREBASE_STORAGE_BUCKET: 'demo-peerlytics.appspot.com',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '0',
  VITE_FIREBASE_APP_ID: 'demo-app',
  VITE_API_URL: 'http://127.0.0.1:5055',
  // Empty: the website uses ws://127.0.0.1:5055/collab, the API's own.
  VITE_COLLAB_URL: '',
  VITE_FLAG_YJS_ENABLED: String(LIVE),
  VITE_FLAG_DOC_TABS_ENABLED: String(LIVE),
  VITE_FLAG_DOCX_EXPORT_ENABLED: 'true',
  VITE_FLAG_AI_CHECKS_AVAILABLE: AI,
  VITE_FLAG_MFA_ENABLED: 'true',
  VITE_FLAG_CSV_INVITE_ENABLED: 'true', // PEER-54
  // Settings can be offered; nothing is ever sent, the key is not a real one.
  VITE_FLAG_PUSH_ENABLED: 'true',
  VITE_FIREBASE_VAPID_KEY: 'visual-check-only',
  BROWSER: 'none',
};

export default defineConfig({
  testDir: './e2e/visual',
  workers: 1,
  timeout: 180_000,
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], baseURL: 'http://127.0.0.1:3100', trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'npx vite --port 3100 --strictPort --host 127.0.0.1',
      url: 'http://127.0.0.1:3100',
      env: emulatorEnv,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: 'node backend/server.js',
      url: 'http://127.0.0.1:5055/api/health',
      env: {
        PORT: '5055',
        CORS_ORIGIN: 'http://127.0.0.1:3100',
        RUN_JOBS: 'false',
        FLAG_AI_PROVIDER: 'legacy',
        FLAG_AI_CHECKS_AVAILABLE: AI,
        PANGRAM_API_KEY: '',
        OPENAI_API_KEY: '',
        LANGUAGETOOL_URL: '',
        HF_API_KEY: '',
        VWT_API_KEY: '',
        SMTP_USER: '',
        SMTP_PASS: '',
        COLLAB_ENABLED: String(LIVE),
        COLLAB_DEBOUNCE_MS: '300',
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
