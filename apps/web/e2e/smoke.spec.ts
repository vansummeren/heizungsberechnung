import { expect, test, type Locator, type Page } from '@playwright/test';

// The main flow on a phone: set up a house, start balancing, record the weather,
// give feedback, change a value, roll it back. Recommendation timing (settling days)
// is covered by the API tests; this checks that the screens work together.

/** Clicks and waits until the change it sends has been answered. */
/** Clicks and waits for the save to be answered; `path` picks the request when a click sends several. */
async function submit(page: Page, button: Locator, path = '/api/') {
  const answered = page.waitForResponse((r) => r.url().includes(path) && r.request().method() !== 'GET');
  await button.click();
  expect((await answered).ok()).toBe(true);
}

/** Picks the room's floor; the first time a floor is named, it is created (D-37: storey number from its name). */
async function chooseFloor(page: Page, floor: string) {
  const select = page.getByLabel('Geschoss', { exact: true });
  const existing = select.locator('option', { hasText: `${floor} (` });
  if ((await existing.count()) > 0) await select.selectOption({ label: (await existing.first().textContent())! });
  else {
    await select.selectOption({ label: 'Neues Geschoss …' });
    await page.getByLabel('Name des Geschosses').fill(floor);
  }
}

async function addRoom(page: Page, room: string, floor: string, setting: string) {
  await page.getByLabel('Raum', { exact: true }).fill(room);
  await chooseFloor(page, floor);
  await submit(page, page.getByRole('button', { name: 'Raum hinzufügen' }), '/rooms');
  // The form starts over once the room is in the list
  await expect(page.getByLabel('Raum', { exact: true })).toHaveValue('');
  const row = page.locator('li', { hasText: room }).first();
  await row.getByLabel('Voreinstellung').fill(setting);
  await submit(page, row.getByRole('button', { name: 'Hinzufügen' }));
  await expect(row.getByText(`Voreinstellung ${setting} / 6`)).toBeVisible();
}

test('set up a house and run a balancing round', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/');
  // D-31: the version is visible before login
  await expect(page.getByText(/^Version \S+$/)).toBeVisible();
  await page.getByRole('link', { name: /anmelden/i }).or(page.getByRole('button', { name: /anmelden/i })).first().click();
  await expect(page.getByRole('heading', { name: 'Deine Häuser' })).toBeVisible();

  // House with generator, one circuit and two rooms
  const house = `Haus ${info.project.name} ${Date.now()}`;
  await page.getByLabel('Bezeichnung').fill(house);
  await page.getByRole('button', { name: 'Haus anlegen' }).click();
  await expect(page.getByRole('heading', { name: house })).toBeVisible();
  // D-30: the house opens read-only; edit mode is switched on by hand
  await expect(page.getByLabel('Hersteller')).toBeDisabled();
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  const card = (title: string) => page.locator('section').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await page.getByLabel('Hersteller').fill('Testkessel');
  await submit(page, card('Wärmeerzeuger').getByRole('button', { name: 'Speichern' }));
  await page.getByLabel('Bezeichnung', { exact: true }).fill('Heizkörper');
  await submit(page, page.getByRole('button', { name: 'Heizkreis hinzufügen' }));
  await addRoom(page, 'Wohnzimmer', 'EG', '6');
  await addRoom(page, 'Küche', 'EG', '4');

  // D-32: existing entries are edited in place; only changed fields are sent
  await page.getByRole('button', { name: 'Ändern: Küche' }).click();
  await page.getByLabel('Raum', { exact: true }).first().fill('Küche/Essen');
  await submit(page, card('Räume').getByRole('button', { name: 'Speichern' }));
  await expect(page.getByText('Küche/Essen')).toBeVisible();

  // Deleting a room, emitter or circuit asks first; cancelled here, so both stay
  const dialogs: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  const kitchen = card('Räume').locator('li', { hasText: 'Küche/Essen' }).first();
  await kitchen.getByRole('button', { name: 'Löschen' }).first().click();
  await kitchen.getByRole('button', { name: 'Löschen' }).nth(1).click();
  await card('Heizkreise (Stränge)').getByRole('button', { name: 'Löschen' }).click();
  expect(dialogs).toEqual([
    'Raum «Küche/Essen» mit seinen Heizflächen löschen?',
    'Heizfläche «Heizkörper» in «Küche/Essen» löschen? Ventil und Einstellungen gehen verloren.',
    'Heizkreis «Heizkörper» löschen?\n\nDie 2 Räume dieses Heizkreises bleiben erhalten, sind danach aber keinem Heizkreis mehr zugeordnet.',
  ]);
  page.removeAllListeners('dialog');
  await expect(page.getByText('Küche/Essen')).toBeVisible();

  // D-33: an invite link is shown once; opening it as someone with access says so
  await submit(page, card('Personen mit Zugriff').getByRole('button', { name: 'Link erstellen' }));
  const link = await page.getByLabel('Einladungslink').inputValue();
  expect(link).toContain('/einladung/');
  await page.getByRole('button', { name: 'Schliessen' }).click();
  await expect(card('Personen mit Zugriff').getByText(/0 von 1 verwendet/)).toBeVisible();

  // Leaving edit mode drops unsaved input and hides the editing actions
  await page.getByLabel('Hersteller').fill('nicht gespeichert');
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByLabel('Hersteller')).toHaveValue('Testkessel');
  await expect(page.getByLabel('Hersteller')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Raum hinzufügen' })).toHaveCount(0);

  // Start, open thermostats, record the outdoor temperature
  await page.getByRole('button', { name: 'Neuen Abgleich starten' }).click();
  await expect(page.getByText('Vorbereitung: Thermostate öffnen')).toBeVisible();
  const processUrl = page.url();

  // D-34: the start page lists what is due, and leads back to the process
  await page.goto(new URL(link).pathname);
  await expect(page.getByText('Du hast bereits Zugriff.')).toBeVisible();
  await page.goto('/');
  const due = card('Anstehend');
  await due.getByRole('link', { name: /Thermostate öffnen/ }).filter({ hasText: house }).click();
  await expect(page).toHaveURL(processUrl);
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

  // D-36: summary with the curve and the rooms, downloadable as CSV
  await page.getByRole('link', { name: `← ${house}` }).click();
  await page.getByRole('link', { name: 'Zusammenfassung und Export' }).click();
  await expect(page.getByRole('heading', { name: `Zusammenfassung «${house}»` })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Vorlauf bei −10 °C' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Küche/Essen' })).toBeVisible();
  const csv = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV herunterladen' }).click();
  expect((await csv).suggestedFilename()).toMatch(/\.csv$/);

  // Theme switch: the in-app choice overrides the system setting
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('dialog', { name: 'Einstellungen' }).getByRole('radio', { name: 'Dunkel' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  expect(errors).toEqual([]);
});
