import { expect, test, type Page } from '@playwright/test';

const BASE_HEALTH = {
  status: 'ok',
  service: 'sairo-backend',
  version: '1.0.0',
  uptimeSeconds: 42,
  gemini: {
    configured: true,
    liveModel: 'gemini-3.8-live',
    textModel: 'gemini-3.8-flash',
    ttsEnabled: true,
  },
  accessCodeRequired: false,
  time: '2026-01-01T00:00:00.000Z',
};

async function mockHealth(page: Page, accessCodeRequired = false): Promise<void> {
  await page.route('**/api/health', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ...BASE_HEALTH, accessCodeRequired }),
    }),
  );
}

async function waitForBoot(page: Page): Promise<void> {
  await expect(page.locator('.boot')).toHaveCount(0, { timeout: 20_000 });
}

test('boots into the holographic command HUD', async ({ page }, testInfo) => {
  await mockHealth(page);
  await page.goto('/');
  await waitForBoot(page);

  await expect(page.locator('.brand__wordmark')).toBeVisible();
  await expect(page.getByRole('button', { name: /engage uplink/i })).toBeVisible();
  await expect(page.locator('.stage')).toBeVisible();
  await expect(page.locator('.core-stage')).toBeVisible();

  if (testInfo.project.name === 'chromium') {
    await expect(page.locator('.status-strip')).toBeVisible();
    await expect(page.getByText('CHANNEL DORMANT').first()).toBeVisible();
    await expect(page.locator('.dock__wave')).toBeVisible();
    await expect(page.getByText('SECURE')).toBeVisible();
  }
});

test('opens system configuration without exposing secrets', async ({ page }) => {
  await mockHealth(page);
  await page.goto('/');
  await waitForBoot(page);

  await page.getByRole('button', { name: 'Open system configuration' }).click();
  const dialog = page.getByRole('dialog', { name: 'System configuration' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('SYSTEM CONFIGURATION')).toBeVisible();
  await expect(
    dialog.getByText('API key is held server-side and never reaches this browser.'),
  ).toBeVisible();
  await expect(dialog.getByText(/GEMINI_API_KEY/)).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('gates voice access behind the clearance dialog', async ({ page }) => {
  await mockHealth(page, true);
  await page.route('**/api/session', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({
        error: {
          code: 'ACCESS_CODE_REQUIRED',
          message: 'A valid access code is required.',
          retryable: false,
        },
      }),
    }),
  );

  await page.goto('/');
  await waitForBoot(page);

  await page.getByRole('button', { name: /engage uplink/i }).click();
  const dialog = page.getByRole('dialog', { name: /operator clearance required/i });
  await expect(dialog).toBeVisible();

  await dialog.getByLabel(/^access code$/i).fill('wrong-code');
  await dialog.getByRole('button', { name: /verify & connect/i }).click();

  await expect(dialog.getByRole('alert')).toContainText(/rejected/i, {
    timeout: 30_000,
  });
  await expect(dialog).toBeVisible();
});
