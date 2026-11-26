import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  testDir: './e2e-connected',
  outputDir: './test-results-connected',
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:5176', channel: 'chrome', trace: 'off', screenshot: 'off' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: [
    { command: 'exec node --import tsx scripts/serve-browser-fixture.ts --browser-tests', stdout: 'pipe',
      cwd: fileURLToPath(new URL('../amigo-oculto-api/', import.meta.url)), url: 'http://127.0.0.1:3003/health',
      reuseExistingServer: false, gracefulShutdown: { signal: 'SIGTERM', timeout: 10000 } },
    { command: 'exec node node_modules/vite/bin/vite.js --mode connected-e2e --host 127.0.0.1 --port 5176 --strictPort',
      url: 'http://127.0.0.1:5176', reuseExistingServer: false, gracefulShutdown: { signal: 'SIGTERM', timeout: 10000 } },
  ],
});
