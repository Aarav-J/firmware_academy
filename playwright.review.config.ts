import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/review',
  timeout: 45000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { outputFolder: 'artifacts/review/test-report', open: 'never' }]],
  outputDir: 'artifacts/review/results',
  use: { baseURL: process.env.REVIEW_BASE_URL ?? 'http://localhost:5173', browserName: 'chromium', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop-dark', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile-dark', use: { viewport: { width: 390, height: 844 } } },
    { name: 'desktop-light', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile-light', use: { viewport: { width: 390, height: 844 } } },
  ],
});
