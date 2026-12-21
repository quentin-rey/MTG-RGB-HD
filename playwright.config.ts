import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

/**
 * Browser scenarios against the production build, as `npm run start` serves it. EUMETSAT is never
 * contacted: e2e/wms.ts answers every request to it.
 *
 * WebKit is not optional. Safari ignored canvas filters for months while every check passed in
 * Chrome (the exports came out unadjusted), and only WebKit catches that class of bug.
 */
export default defineConfig({
  testDir: 'e2e',
  // build/ is already ignored by git and wiped by `npm run clean`.
  outputDir: 'build/test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${PORT}/MTG-RGB-HD/`,
    locale: 'fr-FR',
    acceptDownloads: true,
    // Its requests would escape the tests' simulated network. e2e/pwa.spec.ts turns it back on.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'npm run start',
    env: { PORT: String(PORT) },
    url: `http://localhost:${PORT}/MTG-RGB-HD/`,
    reuseExistingServer: !process.env.CI,
  },
});
