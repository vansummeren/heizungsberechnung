import { expect, test, type Locator, type Page } from '@playwright/test';

// D-35: in the cellar without a connection the process screen still opens, shows the
// last known state, and keeps feedback and changes until the server is back.

async function submit(page: Page, button: Locator) {
  const answered = page.waitForResponse((r) => r.url().includes('/api/') && r.request().method() !== 'GET');
  await button.click();
  expect((await answered).ok()).toBe(true);
}

test('records feedback and a change offline and sends them later', async ({ page, context }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/');
  await page.getByRole('link', { name: /anmelden/i }).or(page.getByRole('button', { name: /anmelden/i })).first().click();
  const house = `Offline ${info.project.name} ${Date.now()}`;
  await page.getByLabel('Bezeichnung').fill(house);
  await page.getByRole('button', { name: 'Haus anlegen' }).click();
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  await page.getByLabel('Bezeichnung', { exact: true }).fill('Heizkörper');
  await submit(page, page.getByRole('button', { name: 'Heizkreis hinzufügen' }));
  await page.getByLabel('Raum', { exact: true }).fill('Bad');
  await submit(page, page.getByRole('button', { name: 'Raum hinzufügen' }));
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('button', { name: 'Neuen Abgleich starten' }).click();
  await page.getByRole('button', { name: /Thermostate sind offen/ }).click();
  await page.getByLabel('Aktuelle Aussentemperatur').fill('1');
  await page.getByRole('button', { name: 'Erfassen' }).click();
  await expect(page.getByText('Freigegeben')).toBeVisible();

  // The service worker is active, so the app shell is saved (it is cached during install).
  // Not `controller`: when the login redirect replaces the page while the worker activates,
  // clients.claim() misses it and this page stays uncontrolled, yet the reload below still
  // goes through the active worker.
  await page.waitForFunction(
    async () => (await navigator.serviceWorker?.getRegistration())?.active?.state === 'activated',
    null,
    { timeout: 15_000 },
  );

  // In the cellar: no connection, the page is opened again
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(/Offline: Du siehst den Stand vom/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Raumrückmeldung' })).toBeVisible();

  await page.getByRole('group', { name: 'Bad' }).getByRole('button', { name: 'Zu kalt' }).click();
  await expect(page.getByRole('group', { name: 'Bad' }).getByRole('button', { name: 'Zu kalt' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByText('Wert manuell ändern').click();
  await page.getByLabel('Was ändern').selectOption({ label: 'Parallelverschiebung (0)' });
  await page.getByLabel('Neuer Wert').fill('-2');
  await page.getByRole('button', { name: 'Übernehmen' }).click();
  const log = page.locator('section', { hasText: 'Änderungsprotokoll' });
  await expect(log.getByText('0 → −2')).toBeVisible();
  await expect(page.getByText('nicht gesendet')).toHaveCount(2);
  await expect(page.getByText('2 Einträge warten')).toBeVisible();

  // Back upstairs: both entries reach the server
  await context.setOffline(false);
  await expect(page.getByText('nicht gesendet')).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole('status')).toHaveCount(0);
  await page.reload();
  await expect(log.getByText('0 → −2')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Bad' }).getByRole('button', { name: 'Zu kalt' })).toHaveAttribute('aria-pressed', 'true');

  expect(errors).toEqual([]);
});

test('server down: reason, logout, reconnecting, and offline mode switched off (D-46)', async ({ page, context }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /anmelden/i }).first().click();
  await expect(page.getByRole('button', { name: 'Haus anlegen' })).toBeVisible();
  await page.waitForFunction(
    async () => (await navigator.serviceWorker?.getRegistration())?.active?.state === 'activated',
    null,
    { timeout: 15_000 },
  );

  // The proxy answers, the app behind it does not.
  const down = (url: URL) => url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/');
  await context.route(down, (route) => route.fulfill({ status: 502, contentType: 'text/html', body: 'Bad gateway' }));
  await page.reload();
  const banner = page.getByRole('status');
  await expect(banner).toContainText('Offline');
  await expect(banner).toContainText('HTTP 502');

  // Logout says why it does not work instead of logging straight in again.
  const dialog = page.waitForEvent('dialog');
  const click = page.getByRole('button', { name: 'Abmelden' }).click();
  const shown = await dialog;
  expect(shown.message()).toContain('Abmelden geht nur mit Verbindung');
  await shown.accept();
  await click;

  await context.unroute(down);
  await banner.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(banner).toHaveCount(0);

  // Switched off: no worker, no saved shell, no saved data.
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  const reloaded = page.waitForEvent('load');
  await page.getByRole('switch', { name: /Offline-Modus/ }).click();
  await reloaded;
  await expect(page.getByRole('button', { name: 'Haus anlegen' })).toBeVisible();
  const left = await page.evaluate(async () => ({
    workers: (await navigator.serviceWorker.getRegistrations()).length,
    shells: (await caches.keys()).length,
    answers: Object.keys(localStorage).filter((k) => k.startsWith('hb:get:')).length,
  }));
  expect(left).toEqual({ workers: 0, shells: 0, answers: 0 });

  await context.route(down, (route) => route.fulfill({ status: 502, contentType: 'text/html', body: 'Bad gateway' }));
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('HTTP 502');
  await context.unroute(down);
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByRole('button', { name: 'Haus anlegen' })).toBeVisible();

  // And on again.
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await expect(page.getByRole('switch', { name: /Offline-Modus/ })).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('switch', { name: /Offline-Modus/ }).click();
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistrations()).length === 1, null, { timeout: 15_000 });
});
