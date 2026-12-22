const creds = {
  admin: [process.env.E2E_ADMIN_EMAIL || 'admin@smartwaste.pk', process.env.E2E_ADMIN_PASSWORD || 'ChangeMe!2026'],
  viewer: ['viewer@smartwaste.pk', process.env.E2E_STAFF_PASSWORD || 'Staff!2026'],
  driver: ['ali.raza@smartwaste.pk', process.env.E2E_DRIVER_PASSWORD || 'Employee!2026'],
};
async function login(page, who) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(creds[who][0]);
  await page.getByLabel('Password').fill(creds[who][1]);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
module.exports = { login, creds };
