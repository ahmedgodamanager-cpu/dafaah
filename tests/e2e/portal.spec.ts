import { test, expect } from '@playwright/test';

/**
 * Playwright E2E — Client Portal Scoping & Phone-Width (390px) Layout (Phase 6)
 *
 * STATUS: Execution pending in preview (no Chromium binary installed in AI Studio preview).
 * Run against the isolated `staging` database once created:
 *   STAGING_BASE_URL=http://localhost:3000 \
 *   STAGING_PORTAL_TOKEN=<token-for-STG-01> \
 *   npx playwright test tests/e2e/portal.spec.ts
 *
 * SAFETY RULE:
 * - Never point this spec at production with write actions.
 * - Read-only portal checks verify zero credential leakage, strict client scoping,
 *   conditional Google Drive link rendering, and zero horizontal overflow at 390x844.
 */

const STAGING_PORTAL_TOKEN = process.env.STAGING_PORTAL_TOKEN || '';
const STAGING_EXPECTED_CLIENT_NAME = process.env.STAGING_EXPECTED_CLIENT_NAME || 'شركة الأفق التجريبي للتجارة';
const STAGING_OTHER_CLIENT_NAME = process.env.STAGING_OTHER_CLIENT_NAME || 'متجر السديم التجريبي';

test.describe('Phase 6 — Client Portal Scoping & Mobile 390px Verification', () => {
  test.skip(
    !STAGING_PORTAL_TOKEN,
    'Pending: Set STAGING_PORTAL_TOKEN against the staging database to run live portal E2E verification.'
  );

  test('renders ONLY the scoped client tasks and ZERO credential strings', async ({ page }) => {
    await page.goto(`/?p=${encodeURIComponent(STAGING_PORTAL_TOKEN)}`);
    await page.waitForLoadState('networkidle');

    // Own client name and read-only badge are visible
    await expect(page.getByRole('heading', { name: STAGING_EXPECTED_CLIENT_NAME })).toBeVisible();
    await expect(page.getByText(/للقراءة فقط/)).toBeVisible();

    // Another staging client's data must NEVER appear
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain(STAGING_OTHER_CLIENT_NAME);
    expect(bodyText).not.toContain('STG-02');

    // Zero credential / password / ciphertext / API token / audit / user-list strings
    expect(bodyText).not.toContain('enc:v1:');
    expect(bodyText).not.toContain('TEST-ONLY-NOT-REAL');
    expect(bodyText).not.toContain('sallaAccounts');
    expect(bodyText).not.toContain('apiToken');
    expect(bodyText).not.toContain('gmailPassword');
    expect(bodyText).not.toContain('الحسابات والباسوردات');
    expect(bodyText).not.toContain('سجل التدقيق');
  });

  test('displays portal cleanly at 390x844 phone viewport with zero horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/?p=${encodeURIComponent(STAGING_PORTAL_TOKEN)}`);
    await page.waitForLoadState('networkidle');

    await expect(page.getByRole('heading', { name: STAGING_EXPECTED_CLIENT_NAME })).toBeVisible();

    const overflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth - document.documentElement.clientWidth;
    });
    expect(overflow).toBeLessThanOrEqual(1);

    // If a Drive link is configured on the staging client, it must be an https:// link; never a broken "#"
    const driveLinks = page.locator('[data-testid="portal-drive-link"]');
    const count = await driveLinks.count();
    if (count > 0) {
      const href = await driveLinks.first().getAttribute('href');
      expect(href).toMatch(/^https:\/\//);
    }
  });
});
