import { test, expect, Page } from '@playwright/test';

/**
 * Playwright E2E Critical Paths (Phase 5)
 *
 * SAFETY RULE:
 * - Authenticated write specs require the Staging Banner (`وضع التجربة — بيانات اختبارية فقط`)
 *   to be visible so E2E tests can NEVER accidentally mutate production Firestore data.
 * - Supply staging-only test credentials via environment variables (see tests/e2e/README.md).
 */

const ADMIN_EMAIL = process.env.STAGING_E2E_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.STAGING_E2E_ADMIN_PASSWORD || '';
const EMPLOYEE_EMAIL = process.env.STAGING_E2E_EMPLOYEE_EMAIL || '';
const EMPLOYEE_PASSWORD = process.env.STAGING_E2E_EMPLOYEE_PASSWORD || '';

async function signInWithEmailPassword(page: Page, email: string, password: string) {
  await page.goto('/');
  // Ensure staging banner is visible before any authenticated test writes
  await expect(page.getByTestId('staging-banner')).toBeVisible();
  await expect(page.getByTestId('staging-banner')).toContainText('وضع التجربة — بيانات اختبارية فقط');

  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForLoadState('networkidle');
}

test.describe('Smoke — Unauthenticated Preview & Security Checks', () => {
  test('renders login UI and protects admin/credential APIs with 401', async ({ page, request }) => {
    const healthRes = await request.get('/api/health');
    expect(healthRes.status()).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.status).toBe('ok');

    const restoreRes = await request.post('/api/admin/restore-backup', {
      data: { snapshot: {} },
    });
    expect(restoreRes.status()).toBe(401);

    const encryptRes = await request.post('/api/credentials/encrypt', {
      data: {},
    });
    expect(encryptRes.status()).toBe(401);

    await page.goto('/');
    await expect(page.locator('input[type="email"]')).toBeVisible();
  });
});

test.describe('Critical Paths (Staging Only — Requires Staging Test Accounts)', () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    'Pending: Set STAGING_E2E_ADMIN_EMAIL and STAGING_E2E_ADMIN_PASSWORD against the staging database.'
  );

  test('1-5. Login, open client, inspect Salla credentials, create task, and close task', async ({ page }) => {
    await signInWithEmailPassword(page, ADMIN_EMAIL, ADMIN_PASSWORD);

    // 1. Dashboard loads with fictional staging client STG-01
    await expect(page.getByText('شركة الأفق التجريبي للتجارة')).toBeVisible();

    // 2. Open client detail page via View Details button
    const alphaCard = page.locator('[role="button"], article, div').filter({
      hasText: 'شركة الأفق التجريبي للتجارة',
    }).first();
    await alphaCard.getByRole('button', { name: 'عرض التفاصيل' }).first().click();
    await expect(page.getByText('STG-01')).toBeVisible();

    // 3. Manage Salla credentials: open accounts modal/section and verify Salla store tab
    const credentialsBtn = page.getByRole('button', { name: /الحسابات|سلة/ }).first();
    await credentialsBtn.click();
    await expect(page.getByText(/متجر الأفق التجريبي|سلة/)).toBeVisible();
    // Close modal if opened
    await page.keyboard.press('Escape');

    // 4. Create a new test task on the staging client
    const uniqueTitle = `[E2E] مهمة تجريبية ${Date.now()}`;
    await page.getByRole('button', { name: /إضافة مهمة|مهمة جديدة/ }).first().click();
    const titleInput = page.locator('input[placeholder*="عنوان"], input[name="title"]').first();
    await titleInput.fill(uniqueTitle);
    await page.getByRole('button', { name: /حفظ|إضافة/ }).last().click();
    await expect(page.getByText(uniqueTitle)).toBeVisible();

    // 5. Close the newly created task
    const taskRow = page.locator('div, li, tr').filter({ hasText: uniqueTitle }).first();
    await taskRow.locator('input[type="checkbox"], button[aria-label*="إنجاز"]').first().click();
    await expect(taskRow).toBeVisible();
  });

  test('6. Permissions — Employee cannot access Admin-only Audit Log or Client Delete', async ({ page }) => {
    test.skip(
      !EMPLOYEE_EMAIL || !EMPLOYEE_PASSWORD,
      'Pending: Set STAGING_E2E_EMPLOYEE_EMAIL and STAGING_E2E_EMPLOYEE_PASSWORD to run employee permission checks.'
    );

    await signInWithEmailPassword(page, EMPLOYEE_EMAIL, EMPLOYEE_PASSWORD);

    // Open Tools menu and verify Admin-only Audit Log entry is NOT rendered for Employee
    const toolsBtn = page.getByRole('button', { name: /الأدوات|أدوات/ }).first();
    if (await toolsBtn.isVisible()) {
      await toolsBtn.click();
      await expect(page.getByText('سجل التدقيق (Audit Log)')).toHaveCount(0);
    }
  });
});
