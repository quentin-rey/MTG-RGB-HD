import { defineConfig } from 'vitest/config';

// Unit tests only. The browser scenarios in e2e/ run under Playwright: Vitest's default pattern
// also matches their `.spec.ts` names and would try to run them without a browser.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
