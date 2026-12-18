import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    open: true,
    proxy: {
      '/api': { target: 'http://localhost:5000', changeOrigin: true },
    },
  },
  // PEER-56: libraries that rarely change get their own files, so a new release of the app
  // doesn't make every browser download them again.
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/.test(id)) return 'react';
          if (/node_modules[\\/](@firebase[\\/](app|auth|util|component|logger)|firebase[\\/](app|auth))[\\/]/.test(id)) return 'firebase-auth';
          return undefined;
        },
      },
    },
  },
  // PEER-53: the CSP browser check (playwright.csp.config.js) serves the build with the policy.
  preview: process.env.CSP_PREVIEW ? { headers: { 'Content-Security-Policy': process.env.CSP_PREVIEW } } : {},
});
