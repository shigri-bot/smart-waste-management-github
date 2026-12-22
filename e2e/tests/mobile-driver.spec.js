const { test, expect } = require('@playwright/test');
const { login } = require('./helpers');

test('driver app is usable on a phone: bottom tabs, no horizontal scroll', async ({ page }) => {
  await login(page, 'driver');
  await expect(page).toHaveURL(/\/employee$/);
  const tabs = page.locator('nav').last();
  for (const t of ['Home', 'Routes', 'Tasks', 'Schedule', 'History', 'Profile']) await expect(tabs.getByText(t)).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await tabs.getByText('Tasks').click();
  await expect(page.getByRole('heading', { name: 'Collection tasks' })).toBeVisible();
});

test('admin dashboard collapses to a menu button on a phone', async ({ page }) => {
  await login(page, 'admin');
  await expect(page.getByRole('button', { name: 'Menu' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
