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
