import { crc32, deflateSync } from 'node:zlib';
import { expect, test, type Locator, type Page } from '@playwright/test';

// FR-01b and FR-01d: upload a plan, calibrate it, place a manifold and the heat
// generator, trace a pipe, read the pipe lengths, upload a PDF page, open the 3D view.

/** Clicks and waits for the save to be answered; `path` picks the request when a click sends several. */
async function submit(page: Page, button: Locator, path = '/api/') {
  const answered = page.waitForResponse((r) => r.url().includes(path) && r.request().method() !== 'GET');
  await button.click();
  expect((await answered).ok()).toBe(true);
}

/** A white PNG with a grey border. */
function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 0, 0, 0, 0], 8);
  const rows = Buffer.alloc((width + 1) * height, 0xff);
  for (let y = 0; y < height; y++) {
    rows[y * (width + 1)] = 0;
    for (let x = 0; x < width; x++) {
      if (x < 4 || y < 4 || x >= width - 4 || y >= height - 4) rows[y * (width + 1) + 1 + x] = 0x80;
    }
  }
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** A small PDF with one rectangle per page. */
function pdf(pages: number): Buffer {
  const objs: string[] = [];
  const kids: string[] = [];
  let next = 3;
  const list: [number, number, number][] = [];
  for (let i = 0; i < pages; i++) {
    const pageId = next++;
    const contentId = next++;
    kids.push(`${pageId} 0 R`);
    list.push([pageId, contentId, i]);
  }
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages} >>`;
  for (const [pageId, contentId, i] of list) {
    const stream = `4 w 40 40 ${160 + i * 80} 160 re S`;
    objs[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Contents ${contentId} 0 R >>`;
    objs[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  }
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let id = 1; id < objs.length; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objs[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  out += offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** Taps the plan at a fraction of its width and height. */
async function tap(plan: Locator, fx: number, fy: number) {
  const box = (await plan.boundingBox())!;
  await plan.click({ position: { x: box.width * fx, y: box.height * fy } });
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

test('plan, manifolds, pipe lengths and the 3D view', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/');
  await page.getByRole('link', { name: /anmelden/i }).or(page.getByRole('button', { name: /anmelden/i })).first().click();
  const house = `Plan ${info.project.name} ${Date.now()}`;
  await page.getByLabel('Bezeichnung').fill(house);
  await page.getByRole('button', { name: 'Haus anlegen' }).click();
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  const card = (title: string) => page.locator('section').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await page.getByLabel('Hersteller').fill('Testkessel');
  await submit(page, card('Wärmeerzeuger').getByRole('button', { name: 'Speichern' }));
  await page.getByLabel('Bezeichnung', { exact: true }).fill('Bodenheizung');
  await submit(page, page.getByRole('button', { name: 'Heizkreis hinzufügen' }));
  for (const room of ['Wohnen', 'Bad']) {
    await page.getByLabel('Raum', { exact: true }).fill(room);
    await chooseFloor(page, 'EG');
    await submit(page, page.getByRole('button', { name: 'Raum hinzufügen' }), '/rooms');
    // The form starts over once the room is in the list
    await expect(page.getByLabel('Raum', { exact: true })).toHaveValue('');
  }
  await page.getByRole('button', { name: 'Fertig' }).click();

  // The optional module has its own page, read-only until "Bearbeiten"
  await page.getByRole('link', { name: 'Pläne und Leitungsnetz' }).click();
  await expect(page.getByRole('heading', { name: 'Pläne und Leitungsnetz' })).toBeVisible();
  await expect(page.getByLabel('Plan hochladen')).toHaveCount(0);
  await page.getByRole('button', { name: 'Bearbeiten' }).click();

  // EG exists through the rooms; add the cellar
  const floors = card('Geschosse');
  await floors.getByLabel('Bezeichnung').last().fill('KG');
  // D-37: the storey number follows from the name until typed in
  await expect(floors.getByLabel('Stockwerk').last()).toHaveValue('-1');
  await floors.getByLabel('Boden auf (m)').last().fill('-2.6');
  await submit(page, floors.getByRole('button', { name: 'Geschoss hinzufügen' }));
  // Ordered by storey, not by when they were added
  await expect(page.getByRole('tab')).toHaveText(['KG', 'EG']);

  // Upload an image plan for EG
  await page.getByLabel('Plan hochladen').setInputFiles({ name: 'eg.png', mimeType: 'image/png', buffer: png(800, 600) });
  const plan = page.getByTestId('plan-svg');
  await expect(plan).toBeVisible();
  await expect(page.getByText('Noch kein Massstab.', { exact: false })).toBeVisible();

  // Calibrate: 400 px of the 800 px wide plan are 4 m
  await page.getByRole('button', { name: 'Massstab', exact: true }).click();
  await tap(plan, 0.1, 0.5);
  await tap(plan, 0.6, 0.5);
  await page.getByLabel('Länge dieser Strecke (m)').fill('4');
  await submit(page, page.getByRole('button', { name: 'Massstab übernehmen' }));
  await expect(page.getByText(/Massstab: 1 m = (99|100)(\.\d)? Bildpunkte/)).toBeVisible();

  // A manifold, placed on the plan, and the heat generator
  const manifolds = card('Verteiler (Unterverteilungen)');
  await manifolds.getByLabel('Bezeichnung').fill('Verteiler EG');
  await manifolds.getByLabel('Geschoss').selectOption({ label: 'EG' });
  await submit(page, manifolds.getByRole('button', { name: 'Verteiler hinzufügen' }));
  await page.getByRole('button', { name: 'Verteiler', exact: true }).click();
  const placed = page.waitForResponse((r) => r.url().includes('/manifolds/') && r.request().method() === 'PATCH');
  await tap(plan, 0.2, 0.2);
  expect((await placed).ok()).toBe(true);
  await page.getByRole('button', { name: 'Wärmeerzeuger', exact: true }).click();
  const gen = page.waitForResponse((r) => r.url().includes('/generators/') && r.request().method() === 'PATCH');
  await tap(plan, 0.05, 0.9);
  expect((await gen).ok()).toBe(true);
  await expect(plan.getByText('Verteiler EG')).toBeVisible();

  // Pipe runs: generator → manifold (traced), manifold → Wohnen (estimated 3 m)
  const runs = card('Leitungen');
  await runs.getByLabel('Rohr-Ø (mm)').fill('28');
  await submit(page, runs.getByRole('button', { name: 'Leitung hinzufügen' }));
  await runs.getByLabel('Von').selectOption({ label: 'Verteiler: Verteiler EG' });
  await runs.getByLabel('Nach').selectOption({ label: 'Wohnen' });
  await runs.getByLabel('Länge geschätzt (m)').fill('3');
  await runs.getByLabel('Rohr-Ø (mm)').fill('16');
  await submit(page, runs.getByRole('button', { name: 'Leitung hinzufügen' }));

  await page.getByRole('button', { name: 'Leitung zeichnen' }).click();
  await page.getByLabel('Leitung', { exact: true }).selectOption({ label: 'Wärmeerzeuger → Verteiler EG' });
  await tap(plan, 0.05, 0.2);
  await expect(page.getByText(/Gezeichnet: 5\.\d m/)).toBeVisible();
  await submit(page, page.getByRole('button', { name: 'Abschliessen' }));
  // 420 px up and 120 px across at 100 px/m
  await expect(runs.getByText(/Waagrecht 5\.\d m \(aus Plan\)/)).toBeVisible();
  const lengths = page.getByTestId('lengths');
  await expect(lengths.locator('li', { hasText: 'Wohnen' }).getByText(/^8\.\d m$/)).toBeVisible();

  // A manifold can be edited; on the same floor it keeps its place on the plan
  const manifoldList = page.getByTestId('manifolds');
  await manifoldList.getByRole('button', { name: 'Ändern' }).click();
  await manifoldList.getByLabel('Bezeichnung').fill('Verteiler Bodenheizung');
  await submit(page, manifoldList.getByRole('button', { name: 'Speichern' }));
  await expect(manifoldList.getByText('Verteiler Bodenheizung', { exact: true })).toBeVisible();
  await expect(plan.getByText('Verteiler Bodenheizung')).toBeVisible();
  await expect(runs.getByText('Wärmeerzeuger → Verteiler Bodenheizung')).toBeVisible();

  // Deleting it warns and names the pipe runs that go with it; cancelled here
  let warning = '';
  page.once('dialog', (d) => {
    warning = d.message();
    void d.dismiss();
  });
  await manifoldList.getByRole('button', { name: 'Löschen' }).click();
  expect(warning).toContain('Verteiler «Verteiler Bodenheizung» löschen?');
  expect(warning).toContain('Damit werden auch diese 2 Leitungen gelöscht:');
  expect(warning).toContain('• Wärmeerzeuger → Verteiler Bodenheizung');
  expect(warning).toContain('• Verteiler Bodenheizung → Wohnen');
  await expect(page.getByTestId('pipe-runs').locator('> li')).toHaveCount(2);

  // Outline a room
  await page.getByRole('button', { name: 'Raum umranden' }).click();
  await page.getByLabel('Raum', { exact: true }).selectOption({ label: 'Bad' });
  for (const [x, y] of [[0.65, 0.6], [0.9, 0.6], [0.9, 0.9], [0.65, 0.9]] as const) await tap(plan, x, y);
  await submit(page, page.getByRole('button', { name: 'Abschliessen' }));
  await expect(plan.locator('polygon')).toHaveCount(1);

  // D-11: a PDF page becomes the cellar plan
  await page.getByRole('tab', { name: 'KG' }).click();
  await page.getByLabel('Plan hochladen').setInputFiles({ name: 'kg.pdf', mimeType: 'application/pdf', buffer: pdf(2) });
  await expect(page.getByText('Seiten im PDF: 2')).toBeVisible();
  await page.getByLabel('Seite mit dem Grundriss').fill('2');
  await expect(page.getByRole('img', { name: 'Grundriss KG' })).toBeVisible();
  await submit(page, page.getByRole('button', { name: 'Diese Seite verwenden' }));
  await expect(page.getByTestId('plan-svg')).toBeVisible();

  // FR-01d: the 3D view loads on demand and draws
  await page.getByRole('link', { name: '3D-Ansicht' }).click();
  await expect(page.getByRole('heading', { name: '3D-Ansicht' })).toBeVisible();
  await expect(page.getByTestId('scene-canvas')).toBeVisible();
  await expect(page.getByText('Dieser Browser kann keine 3D-Grafik darstellen.')).toHaveCount(0);
  await page.getByLabel('Geschosse auseinanderziehen').check();
  await page.getByRole('checkbox', { name: 'KG' }).uncheck();
  await expect(page.getByText('Zu kalt')).toBeVisible(); // legend
  expect(errors).toEqual([]);
});
