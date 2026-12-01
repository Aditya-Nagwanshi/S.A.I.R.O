import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    reducedMotion: 'reduce',
    permissions: ['microphone'],
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  // UI tests are fully mocked at the network boundary; no Gemini key or live
  // backend is needed. This keeps CI deterministic and free of API usage.
  webServer: {
    command: 'npm run build -w frontend && npm run preview -w frontend -- --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    cwd: '..',
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
