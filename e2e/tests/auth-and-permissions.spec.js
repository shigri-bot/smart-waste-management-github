const { test, expect } = require('@playwright/test');
const { login } = require('./helpers');

test('wrong password shows an error and stays on login', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('admin@smartwaste.pk');
  await page.getByLabel('Password').fill('definitely-wrong');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Incorrect email or password');
  await expect(page).toHaveURL(/login/);
});

test('anonymous visitors are redirected to login', async ({ page }) => {
  await page.goto('/admin/bins');
  await expect(page).toHaveURL(/login/);
});

test('admin sees every module and the dashboard cards', async ({ page }) => {
  await login(page, 'admin');
  await expect(page).toHaveURL(/\/admin$/);
  for (const name of ['Bin Management', 'Live Monitoring', 'Users & Access', 'Settings', 'Reports & Analytics'])
    await expect(page.getByRole('link', { name })).toBeVisible();
  await expect(page.getByText('Total bins')).toBeVisible();
});

test('viewer is read-only: no admin menu items, no add buttons, blocked URL', async ({ page }) => {
  await login(page, 'viewer');
  await expect(page.getByRole('link', { name: 'Users & Access' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Bin Management' }).click();
  await expect(page.getByRole('button', { name: 'Add bin' })).toHaveCount(0);
  await page.goto('/admin/users');
  await expect(page.getByRole('alert')).toContainText('users.manage');
});

test('driver lands in the driver app and cannot open the admin area', async ({ page }) => {
  await login(page, 'driver');
  await expect(page).toHaveURL(/\/employee$/);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/employee/);
});

test('request access creates a pending account that cannot sign in', async ({ page }) => {
  const email = `e2e${Date.now()}@example.com`;
  await page.goto('/register');
  await page.getByLabel('Full name').fill('E2E Person');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Passw0rd!x');
  await page.getByLabel('Confirm password').fill('Passw0rd!x');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByRole('status')).toContainText('Request received');
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('Passw0rd!x');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('waiting for administrator approval');
});

test('dark mode toggle persists across reload', async ({ page }) => {
  await login(page, 'admin');
  await page.getByRole('button', { name: 'Toggle dark mode' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
});
