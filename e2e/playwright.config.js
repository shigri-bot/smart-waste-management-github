// Browser end-to-end tests. Needs the whole stack running with seeded data:
//   backend (npm start) + frontend (npm run dev) [+ simulator]; then:  cd e2e && npm install && npm run install-browsers && npm test
const { defineConfig, devices } = require('@playwright/test');
module.exports = defineConfig({
  testDir: './tests', timeout: 30_000, retries: 1, reporter: [['list']],
  use: { baseURL: process.env.E2E_URL || 'http://localhost:5173', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /mobile/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /mobile/ },
  ],
});
