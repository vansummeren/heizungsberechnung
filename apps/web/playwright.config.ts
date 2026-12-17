import { defineConfig, devices } from '@playwright/test';

// D-25: browser smoke test of the main flow against the built app and a real server.
// Needs E2E_DATABASE_URL (a disposable PostgreSQL database) and a prior `npm run build`.
const PORT = 3200;
const databaseUrl = process.env.E2E_DATABASE_URL;
if (!databaseUrl) throw new Error('Set E2E_DATABASE_URL to a disposable PostgreSQL database');

const phone = { ...devices['iPhone 13'], browserName: 'chromium' as const, locale: 'de-CH' };
// Local runs can point at an installed Chromium instead of downloading one.
const launchOptions = process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {};

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'off', launchOptions },
  projects: [
    { name: 'phone-light', use: { ...phone, colorScheme: 'light' } },
    { name: 'phone-dark', use: { ...phone, colorScheme: 'dark' } },
  ],
  webServer: {
    command: 'node ../server/dist/index.js',
    url: `http://127.0.0.1:${PORT}/readyz`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      NODE_ENV: 'development',
      DEV_LOGIN_EMAIL: 'e2e@example.com',
      HOST: '127.0.0.1',
      PORT: String(PORT),
      DATABASE_URL: databaseUrl,
      PUBLIC_URL: `http://127.0.0.1:${PORT}`,
      SESSION_SECRET: 'e2e-session-secret-0123456789abcdef',
      WEB_DIST_PATH: 'dist',
      PLAN_STORAGE_PATH: process.env.E2E_PLAN_PATH ?? '/tmp/hb-e2e-plans',
      LOG_LEVEL: 'warn',
    },
  },
});
