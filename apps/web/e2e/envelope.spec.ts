import { expect, test, type Locator, type Page } from '@playwright/test';

// FR-01c (D-42): walls from a room's outline, a window, a hand-entered wall, the
// estimate per room and house, and the check against the yearly consumption.
// Synthetic house only: a 4 × 3 m room on a plan calibrated at 100 px/m.

async function submit(page: Page, button: Locator, path = '/api/') {
  const answered = page.waitForResponse((r) => r.url().includes(path) && r.request().method() !== 'GET');
  await button.click();
  expect((await answered).ok()).toBe(true);
}

async function api<T>(page: Page, method: 'POST' | 'PATCH', path: string, data: unknown): Promise<T> {
  const res = await page.request.fetch(`/api/v1${path}`, { method, data });
  expect(res.ok(), `${method} ${path}: ${res.status()}`).toBe(true);
  return (await res.json()) as T;
}

interface House {
  id: string;
  floors: { id: string; label: string }[];
}

test('building envelope and heat load estimate', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/');
  await page.getByRole('link', { name: /anmelden/i }).or(page.getByRole('button', { name: /anmelden/i })).first().click();
  await expect(page.getByRole('button', { name: 'Haus anlegen' })).toBeVisible();

  // Set up through the API: the plan page has its own test.
  const created = await api<House>(page, 'POST', '/houses', { name: `Hülle ${info.project.name} ${Date.now()}`, insulationGrade: null });
  const withFloor = await api<House>(page, 'POST', `/houses/${created.id}/floors`, { label: 'EG', level: 0, heightM: 2.5 });
  const floorId = withFloor.floors[0]!.id;
  await api(page, 'PATCH', `/floors/${floorId}`, { scalePxPerM: 100 });
  await api(page, 'POST', `/houses/${created.id}/rooms`, {
    name: 'Wohnen',
    floorId,
    targetTempC: 20,
    polygon: [
      [0, 0],
      [400, 0],
      [400, 300],
      [0, 300],
    ],
  });
  await api(page, 'POST', `/houses/${created.id}/rooms`, { name: 'Bad', floorId, targetTempC: 22 });
  // An outline on a floor whose plan has no scale yet
  const withOg = await api<House>(page, 'POST', `/houses/${created.id}/floors`, { label: 'OG', level: 1, heightM: 2.5 });
  const ogId = withOg.floors.find((f) => f.label === 'OG')!.id;
  await api(page, 'POST', `/houses/${created.id}/rooms`, {
    name: 'Zimmer',
    floorId: ogId,
    targetTempC: 20,
    polygon: [
      [0, 0],
      [300, 0],
      [300, 300],
    ],
  });

  await page.goto(`/haus/${created.id}`);
  await page.getByRole('link', { name: 'Gebäudehülle und Heizlast' }).click();
  await expect(page.getByRole('heading', { name: 'Gebäudehülle und Heizlast' })).toBeVisible();
  // Read-only until "Bearbeiten" (D-30)
  await expect(page.getByRole('button', { name: 'Wände aus Umriss erzeugen' })).toHaveCount(0);
  await expect(page.getByText('Trag die Auslegungs-Aussentemperatur ein', { exact: false })).toBeVisible();

  // Missing scale: a notice at the top and a hint in the room, both lead to the floor on the plan page
  await expect(page.getByText('Für OG fehlt der Massstab.', { exact: false })).toBeVisible();
  const zimmer = page.locator('details').filter({ has: page.locator('summary', { hasText: 'Zimmer' }) });
  await zimmer.locator('summary').click();
  await expect(zimmer.getByText('Umriss vorhanden, aber für OG fehlt der Massstab', { exact: false })).toBeVisible();
  await zimmer.getByRole('link', { name: 'Massstab für OG setzen' }).click();
  await expect(page).toHaveURL(new RegExp(`/haus/${created.id}/plan\\?geschoss=${ogId}$`));
  await expect(page.getByRole('tab', { name: 'OG' })).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Gebäudehülle und Heizlast' })).toBeVisible();

  await page.getByRole('button', { name: 'Bearbeiten' }).click();

  const card = (title: string) => page.locator('section').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  const settings = card('Temperaturen und Annahmen');
  await settings.getByLabel('Auslegungs-Aussentemperatur θe (°C)').fill('-8');
  await submit(page, settings.getByRole('button', { name: 'Speichern' }));
  await expect(page.getByText('Trag die Auslegungs-Aussentemperatur ein', { exact: false })).toHaveCount(0);

  const room = (name: string) => page.locator('details').filter({ has: page.locator('summary', { hasText: name }) });
  const wohnen = room('Wohnen');

  // Walls from the outline: four edges, plus floor and ceiling, collapsed to one line each
  await submit(page, wohnen.getByRole('button', { name: 'Wände aus Umriss erzeugen' }), '/from-outline');
  const line = (name: string) => wohnen.getByRole('button', { name: new RegExp(`^${name}(?!\\d)`) });
  for (const n of [1, 2, 3, 4]) await expect(line(`Wand, Kante ${n}`)).toHaveAttribute('aria-expanded', 'false');
  await expect(line('Boden')).toBeVisible();
  await expect(line('Decke / Dach')).toBeVisible();
  await expect(wohnen.getByRole('form')).toHaveCount(1); // room data only

  // Tapping an edge of the outline selects it and opens that wall, and only that one
  const edge = wohnen.getByRole('button', { name: 'Kante 1 (4.00 m)' });
  await edge.click();
  await expect(edge).toHaveAttribute('aria-pressed', 'true');
  await expect(line('Wand, Kante 1')).toHaveAttribute('aria-expanded', 'true');
  await line('Boden').click();
  await expect(wohnen.getByRole('form', { name: 'Boden', exact: true })).toBeVisible();
  await expect(wohnen.getByRole('form', { name: 'Wand, Kante 1', exact: true })).toHaveCount(0);
  await expect(edge).toHaveAttribute('aria-pressed', 'false');
  await edge.click();
  await expect(wohnen.getByRole('form', { name: 'Boden', exact: true })).toHaveCount(0);

  // Edge 1 is an exterior wall of solid brick (U 1.75) with a 2 m² double-glazed window (U 2.8)
  const wall = wohnen.getByRole('form', { name: 'Wand, Kante 1', exact: true });
  await wall.getByLabel('Grenzt an').selectOption('outside');
  await wall.getByLabel('Konstruktion').selectOption('wall_brick_30');
  await expect(wall.getByText('berechnet nach EN ISO 6946', { exact: false })).toBeVisible();
  await submit(page, wall.getByRole('button', { name: 'Speichern' }), '/surfaces/');
  const opening = wohnen.getByRole('form', { name: 'Fenster oder Tür: Wand, Kante 1', exact: true });
  await opening.getByLabel('Fläche (m²)').fill('2');
  await opening.getByLabel('Konstruktion').selectOption('window_double');
  await submit(page, opening.getByRole('button', { name: 'Fenster oder Tür' }), '/surfaces');
  await expect(wohnen.getByRole('form', { name: 'Fenster', exact: true })).toBeVisible();

  // H = (1.75 + 0.1) · 8 + (2.8 + 0.1) · 2 + 0.34 · 0.5 · 30 = 25.7 W/K; Φ = 25.7 · 28 K ≈ 720 W, 60 W/m²
  await expect(wohnen.locator('summary')).toContainText('720 W');
  await expect(wohnen.locator('summary')).toContainText('60 W/m²');
  // Inner walls against rooms at the same temperature need neither area nor U-value
  await expect(wohnen.locator('summary').getByText('unvollständig')).toHaveCount(0);

  // A room without outline: a wall by hand against an unheated room, own U-value
  const bad = room('Bad');
  await expect(bad.getByText('Noch kein Umriss.', { exact: false })).toBeVisible();
  await bad.getByRole('button', { name: 'Fläche hinzufügen' }).click();
  const add = bad.getByRole('form', { name: 'Fläche hinzufügen', exact: true });
  await add.getByLabel('Fläche (m²)').fill('6');
  await add.getByLabel('Grenzt an').selectOption('unheated_room');
  await add.getByLabel('Konstruktion').selectOption('');
  await add.getByLabel('U-Wert (W/m²K)').fill('1');
  await submit(page, add.getByRole('button', { name: 'Fläche hinzufügen' }), '/surfaces');
  // The new wall opens for windows and doors
  await expect(bad.getByRole('form', { name: 'Wand', exact: true })).toBeVisible();
  // 1.0 · 6 · (22 − 10) = 72 W, independent of θe; without volume no ventilation loss yet
  await expect(bad.locator('summary')).toContainText('70 W');
  await expect(bad.locator('summary').getByText('unvollständig')).toBeVisible();
  const data = bad.getByRole('form', { name: 'Raumdaten Bad' });
  await data.getByLabel('Volumen (m³)').fill('15');
  await submit(page, data.getByRole('button', { name: 'Speichern' }), '/rooms/');
  // + 0.34 · 0.5 · 15 · 30 K ≈ 77 W
  await expect(bad.locator('summary')).toContainText('150 W');
  await expect(bad.locator('summary').getByText('unvollständig')).toHaveCount(0);

  const result = card('Ergebnis');
  await expect(result.getByText('870 W', { exact: true })).toBeVisible();

  // Consumption check: 200 l oil · 10 kWh · 0.9 · 0.85 / 2000 h ≈ 765 W
  const consumption = card('Verbrauch');
  await consumption.getByLabel('Energieträger').selectOption('oil');
  await submit(page, consumption.getByRole('button', { name: 'Speichern' }), '/envelope');
  await consumption.getByLabel('Menge (l)').fill('200');
  await submit(page, consumption.getByRole('button', { name: 'Hinzufügen' }), '/consumption/');
  await expect(result.getByText('770 W', { exact: true })).toBeVisible();
  await expect(result.getByText('Hülle / Verbrauch: 113 %', { exact: false })).toBeVisible();
  await expect(result.getByText('innerhalb von 30 %', { exact: false })).toBeVisible();

  // Deleting a surface asks first
  let question = '';
  page.once('dialog', (d) => {
    question = d.message();
    void d.accept();
  });
  await submit(page, wohnen.getByRole('form', { name: 'Fenster', exact: true }).getByRole('button', { name: 'Löschen' }), '/surfaces/');
  expect(question).toBe('Fenster löschen?');
  await expect(wohnen.getByRole('form', { name: 'Fenster', exact: true })).toHaveCount(0);

  // Read-only again: the exterior wall shows its adjacency and construction
  await page.getByRole('button', { name: 'Fertig' }).click();
  await wohnen.locator('summary').click();
  await expect(wohnen.getByText('Vollziegel 30 cm, verputzt, ungedämmt')).toBeVisible();
  await expect(wohnen.getByText('Aussenluft')).toBeVisible();

  // The printable summary carries the estimate, per room and for the house (D-36)
  await page.goto(`/haus/${created.id}/zusammenfassung`);
  const summary = card('Gebäudehülle und Heizlast');
  await expect(summary.getByText('Abschätzung', { exact: true })).toBeVisible();
  await expect(summary.getByText('Grundlage: θe −8 °C', { exact: false })).toBeVisible();
  await expect(card('Räume').getByRole('columnheader', { name: 'Heizlast' })).toBeVisible();
  expect(errors).toEqual([]);
});
