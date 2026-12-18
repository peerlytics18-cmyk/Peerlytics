// PEER-53: the built website under its Content Security Policy, on the emulators. The site is
// built and served by `vite preview` with the same policy as firebase.json, but with the
// emulators' and the local API's addresses (src/utils/csp.js). e2e/csp/csp.spec.js fails on any
// address or script the policy blocks. Run with `npm run test:csp`.
import { defineConfig, devices } from '@playwright/test';
import { buildCsp } from './src/utils/csp.js';

const API = 'http://127.0.0.1:5056';
const csp = buildCsp({
  api: API,
  authDomain: 'demo-peerlytics.firebaseapp.com',
  extraConnect: ['http://127.0.0.1:9099', 'http://127.0.0.1:8180', 'ws://127.0.0.1:8180'],
});

const siteEnv = {
  VITE_USE_EMULATORS: 'true',
  VITE_FIREBASE_API_KEY: 'demo-key',
  VITE_FIREBASE_AUTH_DOMAIN: 'demo-peerlytics.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'demo-peerlytics',
  VITE_FIREBASE_STORAGE_BUCKET: 'demo-peerlytics.appspot.com',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '0',
  VITE_FIREBASE_APP_ID: 'demo-app',
  VITE_API_URL: API,
  VITE_COLLAB_URL: '',
  VITE_FLAG_YJS_ENABLED: 'true',
  VITE_FLAG_DOC_TABS_ENABLED: 'true',
  VITE_FLAG_DOCX_EXPORT_ENABLED: 'true',
  VITE_FLAG_AI_CHECKS_AVAILABLE: 'true',
  CSP_PREVIEW: csp,
  BROWSER: 'none',
};

export default defineConfig({
  testDir: './e2e/csp',
  workers: 1,
  timeout: 180_000,
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], baseURL: 'http://127.0.0.1:3200' },
  webServer: [
    {
      command: 'npx vite build --outDir dist-csp && npx vite preview --outDir dist-csp --port 3200 --strictPort --host 127.0.0.1',
      url: 'http://127.0.0.1:3200',
      env: siteEnv,
      reuseExistingServer: false,
      timeout: 240_000,
    },
    {
      command: 'node backend/server.js',
      url: `${API}/api/health`,
      env: {
        PORT: '5056',
        CORS_ORIGIN: 'http://127.0.0.1:3200',
        RUN_JOBS: 'false',
        FLAG_AI_PROVIDER: 'legacy',
        PANGRAM_API_KEY: '',
        OPENAI_API_KEY: '',
        LANGUAGETOOL_URL: '',
        HF_API_KEY: '',
        VWT_API_KEY: '',
        SMTP_USER: '',
        SMTP_PASS: '',
        COLLAB_ENABLED: 'true',
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
