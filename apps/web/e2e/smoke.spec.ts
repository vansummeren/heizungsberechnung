import { expect, test, type Page } from '@playwright/test';

// The main flow on a phone: set up a house, start balancing, record the weather,
// give feedback, change a value, roll it back. Recommendation timing (settling days)
// is covered by the API tests; this checks that the screens work together.

async function addRoom(page: Page, room: string, floor: string, setting: string) {
  await page.getByLabel('Raum', { exact: true }).fill(room);
  await page.getByLabel('Geschoss').fill(floor);
  await page.getByRole('button', { name: 'Raum hinzufügen' }).click();
  const row = page.locator('li', { hasText: room }).first();
  await row.getByLabel('Voreinstellung').fill(setting);
  await row.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(row.getByText(`Voreinstellung ${setting} / 6`)).toBeVisible();
}

test('set up a house and run a balancing round', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/');
  await page.getByRole('link', { name: /anmelden/i }).or(page.getByRole('button', { name: /anmelden/i })).first().click();
  await expect(page.getByRole('heading', { name: 'Deine Häuser' })).toBeVisible();

  // House with generator, one circuit and two rooms
  const house = `Haus ${info.project.name} ${Date.now()}`;
  await page.getByLabel('Bezeichnung').fill(house);
  await page.getByRole('button', { name: 'Haus anlegen' }).click();
  await expect(page.getByRole('heading', { name: house })).toBeVisible();
  await page.getByLabel('Hersteller').fill('Testkessel');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByLabel('Bezeichnung', { exact: true }).fill('Heizkörper');
  await page.getByRole('button', { name: 'Heizkreis hinzufügen' }).click();
  await expect(page.getByText('Steigung').first()).toBeVisible();
  await addRoom(page, 'Wohnzimmer', 'EG', '6');
  await addRoom(page, 'Küche', 'EG', '4');

  // Start, open thermostats, record the outdoor temperature
  await page.getByRole('button', { name: 'Neuen Abgleich starten' }).click();
  await expect(page.getByText('Vorbereitung: Thermostate öffnen')).toBeVisible();
  await page.getByRole('button', { name: /Thermostate sind offen/ }).click();
  await page.getByLabel('Aktuelle Aussentemperatur').fill('2');
  await page.getByRole('button', { name: 'Erfassen' }).click();
  await expect(page.getByText('Freigegeben')).toBeVisible();
  // Right after opening the thermostats the system settles first (D-17)
  await expect(page.getByText(/Einschwingen bis/)).toBeVisible();

  // Room feedback
  await page.getByRole('group', { name: 'Wohnzimmer' }).getByRole('button', { name: 'Zu warm' }).click();
  await expect(page.getByRole('group', { name: 'Wohnzimmer' }).getByRole('button', { name: 'Zu warm' })).toHaveAttribute('aria-pressed', 'true');

  // Manual change of the shift, then roll it back
  await page.getByText('Wert manuell ändern').click();
  await page.getByLabel('Was ändern').selectOption({ label: 'Parallelverschiebung (0)' });
  await page.getByLabel('Neuer Wert').fill('-2');
  await page.getByRole('button', { name: 'Übernehmen' }).click();
  const log = page.locator('section', { hasText: 'Änderungsprotokoll' });
  await expect(log.getByText('0 → −2')).toBeVisible();
  await log.getByRole('button', { name: 'Zurücksetzen' }).click();
  await expect(log.getByText('rückgängig gemacht')).toBeVisible();
  await expect(log.getByText('−2 → 0')).toBeVisible();

  // Theme switch: the in-app choice overrides the system setting
  await page.getByRole('radio', { name: 'Dunkel' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  expect(errors).toEqual([]);
});
