import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';
import { expect, test, type Locator, type Page } from '@playwright/test';

// D-44: the screenshots of the manual (public/help/*.webp), taken from an invented
// "Musterhaus" with a plan drawn here, never from real plans. Runs only on request:
//   HELP_SHOTS=1 npm run help:shots   (in apps/web, after a root `npm run build`)
// Both projects run, one after the other, so every picture exists in a light and a dark
// version. Use a disposable database: other houses in it are archived on the way.

test.skip(!process.env.HELP_SHOTS, 'Only for npm run help:shots');

const OUT = path.resolve(import.meta.dirname, '../public/help');
/** Pictures are stored at twice the phone width: sharp on a phone, small to download. */
const MAX_WIDTH = 780;

async function api<T>(page: Page, method: 'POST' | 'PATCH' | 'PUT', url: string, data?: unknown): Promise<T> {
  const res = await page.request.fetch(`/api/v1${url}`, { method, data: data ?? {} });
  expect(res.ok(), `${method} ${url}: ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()) as T;
}

interface House {
  id: string;
  floors: { id: string; label: string }[];
  generators: { id: string }[];
  circuits: { id: string; name: string }[];
  rooms: { id: string; name: string }[];
  manifolds: { id: string; name: string }[];
  surfaces: { id: string; roomId: string; kind: string; edgeIndex: number | null }[];
}

/** Saves a locator (or a clip of the page) as WebP, in the theme of the project. */
async function shot(page: Page, name: string, target: Locator, theme: string) {
  await target.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250); // transitions
  const png = await target.screenshot({ animations: 'disabled' });
  // Converted on a blank page of its own: the app page may navigate meanwhile.
  const blank = await page.context().newPage();
  const webp = await blank.evaluate(
    async ({ b64, max }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const scale = Math.min(1, max / img.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/webp', 0.82).split(',')[1]!;
    },
    { b64: png.toString('base64'), max: MAX_WIDTH },
  );
  await blank.close();
  expect(webp.length, `${name}: empty picture`).toBeGreaterThan(1000);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, `${name}-${theme}.webp`), Buffer.from(webp, 'base64'));
}

/** An invented ground floor plan, 10 × 7.2 m at 100 px/m, drawn in the browser. */
async function drawPlan(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1000;
    c.height = 720;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = '#333';
    g.lineCap = 'square';
    const wall = (w: number, pts: number[][]) => {
      g.lineWidth = w;
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x!, y!) : g.moveTo(x!, y!)));
      g.stroke();
    };
    wall(14, [[40, 40], [960, 40], [960, 680], [40, 680], [40, 40]]);
    wall(8, [[600, 40], [600, 200]]);
    wall(8, [[600, 300], [600, 680]]);
    wall(8, [[40, 440], [260, 440]]);
    wall(8, [[360, 440], [700, 440]]);
    wall(8, [[800, 440], [960, 440]]);
    // door swings
    g.lineWidth = 1.5;
    for (const [x, y, r, a0, a1] of [[260, 440, 100, 0, Math.PI / 2], [700, 440, 100, 0, Math.PI / 2], [600, 200, 100, 0, Math.PI / 2]] as const) {
      g.beginPath();
      g.moveTo(x, y);
      g.arc(x, y, r, a0, a1);
      g.stroke();
    }
    // windows
    g.lineWidth = 4;
    g.strokeStyle = '#7aa7d9';
    for (const [x1, y1, x2, y2] of [[140, 40, 300, 40], [380, 40, 520, 40], [720, 40, 860, 40], [40, 160, 40, 320]] as const) {
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    }
    g.fillStyle = '#555';
    g.font = '28px sans-serif';
    g.textAlign = 'center';
    g.fillText('Wohnen', 320, 250);
    g.fillText('Küche', 780, 250);
    g.fillText('Gang', 320, 580);
    g.fillText('Technik', 780, 580);
    return c.toDataURL('image/png').split(',')[1]!;
  });
  return Buffer.from(b64, 'base64');
}

test('screenshots for the manual', async ({ page }, info) => {
  test.setTimeout(180_000);
  const theme = info.project.name.endsWith('dark') ? 'dark' : 'light';
  const card = (title: string) => page.locator('section').filter({ has: page.getByRole('heading', { name: title, exact: true }) }).first();

  await page.goto('/');
  await page.getByRole('link', { name: /anmelden/i }).or(page.getByRole('button', { name: /anmelden/i })).first().click();
  await expect(page.getByRole('button', { name: 'Haus anlegen' })).toBeVisible();
  // Crops below the sticky header must not be covered by it.
  const unstick = () => page.addStyleTag({ content: 'header.sticky { position: static !important; }' });

  // ------------------------------------------------------------ the invented house
  let h = await api<House>(page, 'POST', '/houses', { name: `Musterhaus ${theme === 'dark' ? '2' : '1'}`, insulationGrade: 'partly_renovated' });
  const hid = h.id;
  h = await api<House>(page, 'POST', `/houses/${hid}/floors`, { label: 'EG', level: 0, heightM: 2.5 });
  h = await api<House>(page, 'POST', `/houses/${hid}/floors`, { label: 'OG', level: 1, heightM: 2.5 });
  const eg = h.floors.find((f) => f.label === 'EG')!.id;
  const og = h.floors.find((f) => f.label === 'OG')!.id;
  const plan = await drawPlan(page);
  const up = await page.request.fetch(`/api/v1/floors/${eg}/plan`, { method: 'PUT', data: plan, headers: { 'content-type': 'image/png' } });
  expect(up.ok(), await up.text()).toBe(true);
  await api(page, 'PATCH', `/floors/${eg}`, { scalePxPerM: 100 });
  h = await api<House>(page, 'POST', `/houses/${hid}/generators`, {
    type: 'oil',
    manufacturer: 'Musterkessel',
    model: 'Typ 24',
    manualNotes: 'Heizkurve: Menü 2 › Heizkreise › Kennlinie',
    floorId: eg,
    posX: 880,
    posY: 600,
  });
  const gen = h.generators[0]!.id;
  h = await api<House>(page, 'POST', `/houses/${hid}/circuits`, { name: 'Bodenheizung', supplyLevel: 'low', slope: 0.6, shift: 0, generatorId: gen, sortOrder: 0 });
  h = await api<House>(page, 'POST', `/houses/${hid}/circuits`, { name: 'Heizkörper', supplyLevel: 'high', slope: 1.4, shift: 0, generatorId: gen, sortOrder: 1 });
  const floorCircuit = h.circuits.find((c) => c.name === 'Bodenheizung')!.id;
  const radCircuit = h.circuits.find((c) => c.name === 'Heizkörper')!.id;
  const rooms: [string, string, string, number, Record<string, unknown>][] = [
    ['Wohnen', floorCircuit, eg, 21, { posX: 320, posY: 300, polygon: [[40, 40], [600, 40], [600, 440], [40, 440]] }],
    ['Küche', floorCircuit, eg, 20, { posX: 780, posY: 300, polygon: [[600, 40], [960, 40], [960, 440], [600, 440]] }],
    ['Schlafen', radCircuit, og, 18, { volumeM3: 35 }],
    ['Kind', radCircuit, og, 20, { volumeM3: 30 }],
    ['Bad OG', radCircuit, og, 22, { volumeM3: 15 }],
  ];
  for (const [name, circuitId, floorId, targetTempC, extra] of rooms) {
    h = await api<House>(page, 'POST', `/houses/${hid}/rooms`, { name, circuitId, floorId, targetTempC, sortOrder: 0, ...extra });
  }
  const room = (name: string) => h.rooms.find((r) => r.name === name)!.id;
  await api(page, 'POST', `/rooms/${room('Wohnen')}/emitters`, { name: 'Kreis 1', type: 'underfloor_loop', flowLMin: 2.5 });
  await api(page, 'POST', `/rooms/${room('Wohnen')}/emitters`, { name: 'Kreis 2', type: 'underfloor_loop', flowLMin: 2.5 });
  await api(page, 'POST', `/rooms/${room('Küche')}/emitters`, { name: 'Kreis 3', type: 'underfloor_loop', flowLMin: 2 });
  for (const r of ['Schlafen', 'Kind', 'Bad OG']) await api(page, 'POST', `/rooms/${room(r)}/emitters`, { type: 'radiator', setting: 6, scaleMax: 6 });
  h = await api<House>(page, 'POST', `/houses/${hid}/manifolds`, { name: 'Verteiler EG', circuitId: floorCircuit, floorId: eg, posX: 560, posY: 480 });
  const manifold = h.manifolds[0]!.id;
  await api(page, 'POST', `/houses/${hid}/pipe-runs`, { circuitId: floorCircuit, fromGeneratorId: gen, toManifoldId: manifold, diameterMm: 28, floorId: eg, path: [[880, 600], [880, 480], [560, 480]] });
  await api(page, 'POST', `/houses/${hid}/pipe-runs`, { circuitId: floorCircuit, fromManifoldId: manifold, toRoomId: room('Wohnen'), diameterMm: 16, floorId: eg, path: [[560, 480], [560, 300], [320, 300]] });
  await api(page, 'POST', `/houses/${hid}/pipe-runs`, { circuitId: floorCircuit, fromManifoldId: manifold, toRoomId: room('Küche'), diameterMm: 16, floorId: eg, path: [[560, 480], [660, 480], [660, 300], [780, 300]] });
  for (const [r, m] of [['Schlafen', 9], ['Kind', 12], ['Bad OG', 6]] as const) {
    await api(page, 'POST', `/houses/${hid}/pipe-runs`, { circuitId: radCircuit, fromGeneratorId: gen, toRoomId: room(r), diameterMm: 15, estimatedLengthM: m });
  }

  // Envelope: walls of the two ground-floor rooms from their outlines (D-42)
  await api(page, 'PATCH', `/houses/${hid}/envelope`, { designOutdoorC: -8, energyCarrier: 'oil' });
  await api(page, 'PUT', `/houses/${hid}/consumption/2024`, { amount: 620 });
  await api(page, 'PUT', `/houses/${hid}/consumption/2025`, { amount: 660 });
  for (const r of ['Wohnen', 'Küche']) h = await api<House>(page, 'POST', `/rooms/${room(r)}/surfaces/from-outline`);
  const surface = (r: string, kind: string, edge: number | null = null) =>
    h.surfaces.find((s) => s.roomId === room(r) && s.kind === kind && s.edgeIndex === edge)!.id;
  const outside = { adjacency: 'outside', construction: 'wall_brick_30_ins12' };
  await api(page, 'PATCH', `/surfaces/${surface('Wohnen', 'wall', 0)}`, outside);
  await api(page, 'PATCH', `/surfaces/${surface('Wohnen', 'wall', 3)}`, outside);
  await api(page, 'PATCH', `/surfaces/${surface('Wohnen', 'wall', 2)}`, { adjacency: 'unheated_room', construction: 'wall_brick_30' });
  await api(page, 'PATCH', `/surfaces/${surface('Wohnen', 'floor')}`, { adjacency: 'cellar', construction: 'floor_concrete_20' });
  await api(page, 'PATCH', `/surfaces/${surface('Küche', 'wall', 0)}`, outside);
  await api(page, 'PATCH', `/surfaces/${surface('Küche', 'wall', 1)}`, outside);
  await api(page, 'PATCH', `/surfaces/${surface('Küche', 'floor')}`, { adjacency: 'cellar', construction: 'floor_concrete_20' });
  for (const [wall, area] of [[surface('Wohnen', 'wall', 0), 3.2], [surface('Wohnen', 'wall', 3), 2], [surface('Küche', 'wall', 0), 1.6]] as const) {
    await api(page, 'POST', `/rooms/${h.surfaces.find((s) => s.id === wall)!.roomId}/surfaces`, { kind: 'window', parentId: wall, areaM2: area, construction: 'window_double_lowe' });
  }

  // ------------------------------------------------------------ house page
  await page.goto(`/haus/${hid}`);
  await unstick();
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toBeVisible();
  await shot(page, 'house-areas', page.locator('main > div > div').first(), theme);
  await shot(page, 'house-rooms', card('Räume'), theme);
  await shot(page, 'house-circuits', card('Heizkreise (Stränge)'), theme);
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  await shot(page, 'house-generator', card('Wärmeerzeuger'), theme);
  await shot(page, 'sharing', card('Personen mit Zugriff'), theme);
  await page.getByRole('button', { name: 'Fertig' }).click();

  // ------------------------------------------------------------ balancing process
  await page.getByRole('button', { name: 'Neuen Abgleich starten' }).click();
  await expect(page.getByText('Vorbereitung: Thermostate öffnen')).toBeVisible();
  const pid = page.url().split('/').at(-1)!;
  await unstick();
  await shot(page, 'process-checklist', card('Vorbereitung: Thermostate öffnen'), theme);
  await api(page, 'POST', `/processes/${pid}/thermostats-opened`);
  // Settling (D-06, D-17) would take three days: move the start back instead of waiting.
  const sql = postgres(process.env.E2E_DATABASE_URL!, { max: 1 });
  await sql`UPDATE balancing_processes SET thermostats_opened_at = now() - interval '4 days', started_at = now() - interval '4 days' WHERE id = ${pid}`;
  await sql.end();
  const day = 24 * 3600 * 1000;
  await api(page, 'POST', `/processes/${pid}/readings`, { id: randomUUID(), tempC: 3, recordedAt: new Date(Date.now() - 2 * day).toISOString() });
  await api(page, 'POST', `/processes/${pid}/readings`, { id: randomUUID(), tempC: 2 });
  const feedback: [string, string][] = [['Wohnen', 'perfect'], ['Küche', 'too_warm'], ['Schlafen', 'too_warm'], ['Kind', 'perfect'], ['Bad OG', 'perfect']];
  for (const [r, f] of feedback) {
    await api(page, 'POST', `/processes/${pid}/observations`, { id: randomUUID(), roomId: room(r), feedback: f, valvesOpen: true });
  }

  // Start page with the due list: other houses in the test database are archived first
  // (the projects run one after the other, see the npm script).
  const db = postgres(process.env.E2E_DATABASE_URL!, { max: 1 });
  await db`UPDATE houses SET archived_at = now() WHERE id <> ${hid} AND archived_at IS NULL`;
  await db.end();
  await page.goto('/');
  await unstick();
  await expect(card('Anstehend')).toBeVisible();
  await shot(page, 'start-due', card('Anstehend'), theme);

  await page.goto(`/abgleich/${pid}`);
  await unstick();
  await expect(page.getByText('Freigegeben')).toBeVisible();
  await shot(page, 'process-weather', card('Aussentemperatur'), theme);
  const radiators = card('Heizkörper');
  await expect(radiators.getByText('Empfehlung')).toBeVisible();
  await shot(page, 'process-circuit', radiators, theme);
  await shot(page, 'process-rooms', card('Raumrückmeldung'), theme);
  await radiators.getByRole('button', { name: 'Übernehmen' }).first().click();
  await expect(card('Änderungsprotokoll').getByText('Zurücksetzen').first()).toBeVisible();
  await shot(page, 'process-log', card('Änderungsprotokoll'), theme);

  // ------------------------------------------------------------ plans
  await page.goto(`/haus/${hid}/plan`);
  await unstick();
  const egCard = card('EG');
  await expect(egCard.getByRole('img').or(egCard.locator('svg')).first()).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, 'plan-editor', egCard, theme);
  await shot(page, 'plan-lengths', card('Leitungslängen je Raum'), theme);
  await shot(page, 'plan-floors', card('Geschosse'), theme);

  // ------------------------------------------------------------ envelope
  await page.goto(`/haus/${hid}/huelle`);
  await unstick();
  await shot(page, 'envelope-result', card('Ergebnis'), theme);
  const wohnen = page.locator('details').filter({ has: page.locator('summary', { hasText: 'Wohnen' }) });
  await wohnen.locator('summary').click();
  await shot(page, 'envelope-room', wohnen, theme);
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  await wohnen.getByRole('button', { name: 'Kante 1 (5.60 m)' }).click();
  const wall = wohnen.locator('li').filter({ has: page.getByRole('form', { name: 'Wand, Kante 1', exact: true }) }).first();
  await expect(wall).toBeVisible();
  await shot(page, 'envelope-wall', wall, theme);
  await page.getByRole('button', { name: 'Fertig' }).click();
  await shot(page, 'envelope-consumption', card('Verbrauch'), theme);

  // ------------------------------------------------------------ summary
  await page.goto(`/haus/${hid}/zusammenfassung`);
  await unstick();
  await shot(page, 'summary-curves', card('Heizkreise (Stränge)'), theme);
  await shot(page, 'summary-heatload', card('Gebäudehülle und Heizlast'), theme);
});
