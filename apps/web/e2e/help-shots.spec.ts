import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';
import { expect, test, type Locator, type Page } from '@playwright/test';
import deCH from '../src/i18n/locales/de-CH.json' with { type: 'json' };
import en from '../src/i18n/locales/en.json' with { type: 'json' };

// D-44, D-45: the screenshots of the manual (public/help/<lang>/*.webp), taken from an
// invented house with a plan drawn here, never from real plans. Runs only on request:
//   npm run help:shots   (in apps/web, after a root `npm run build`)
// Both projects run, one after the other, so every picture exists in a light and a dark
// version, and each in German and English, with the invented house named in that
// language. Use a disposable database: other houses in it are archived on the way.

test.skip(!process.env.HELP_SHOTS, 'Only for npm run help:shots');

const OUT = path.resolve(import.meta.dirname, '../public/help');
const LOCALES = { 'de-CH': deCH, en } as const;
type Lang = keyof typeof LOCALES;

/** The UI text of a key in a language, as the app shows it (for finding elements). */
function translator(lang: Lang) {
  return (key: string, vars: Record<string, string | number> = {}): string => {
    const value = key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], LOCALES[lang]);
    if (typeof value !== 'string') throw new Error(`no text for ${key}`);
    return value.replace(/\{\{(\w+)\}\}/g, (_, v: string) => String(vars[v]));
  };
}

/** Names in the invented house, in the language of the pictures. */
const NAMES = {
  'de-CH': {
    house: 'Musterhaus', ground: 'EG', upper: 'OG', manufacturer: 'Musterkessel', model: 'Typ 24',
    notes: 'Heizkurve: Menü 2 › Heizkreise › Kennlinie', underfloor: 'Bodenheizung', radiators: 'Heizkörper',
    living: 'Wohnen', kitchen: 'Küche', hall: 'Gang', utility: 'Technik', bedroom: 'Schlafen', child: 'Kind', bath: 'Bad OG',
    loop: 'Kreis', manifold: 'Verteiler EG',
  },
  en: {
    house: 'Sample house', ground: 'GF', upper: '1F', manufacturer: 'Sample boiler', model: 'Type 24',
    notes: 'Heating curve: menu 2 › circuits › curve', underfloor: 'Underfloor', radiators: 'Radiators',
    living: 'Living room', kitchen: 'Kitchen', hall: 'Hall', utility: 'Utility', bedroom: 'Bedroom', child: 'Kids room', bath: 'Bathroom 1F',
    loop: 'Loop', manifold: 'Manifold GF',
  },
} as const;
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
async function shot(page: Page, lang: Lang, name: string, target: Locator, theme: string) {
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
  mkdirSync(path.join(OUT, lang), { recursive: true });
  writeFileSync(path.join(OUT, lang, `${name}-${theme}.webp`), Buffer.from(webp, 'base64'));
}

/** An invented ground floor plan, 10 × 7.2 m at 100 px/m, drawn in the browser. */
async function drawPlan(page: Page, labels: readonly string[]): Promise<Buffer> {
  const b64 = await page.evaluate((labels) => {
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
    const at = [[320, 250], [780, 250], [320, 580], [780, 580]] as const;
    labels.forEach((l, i) => g.fillText(l, at[i]![0], at[i]![1]));
    return c.toDataURL('image/png').split(',')[1]!;
  }, labels);
  return Buffer.from(b64, 'base64');
}

for (const lang of Object.keys(LOCALES) as Lang[]) test(`screenshots for the manual (${lang})`, async ({ page }, info) => {
  test.setTimeout(180_000);
  const theme = info.project.name.endsWith('dark') ? 'dark' : 'light';
  const T = translator(lang);
  const N = NAMES[lang];
  await page.addInitScript((l) => localStorage.setItem('hb.lang', l), lang);
  const card = (title: string) => page.locator('section').filter({ has: page.getByRole('heading', { name: title, exact: true }) }).first();

  await page.goto('/');
  await page.getByRole('link', { name: T('auth.login') }).first().click();
  await expect(page.getByRole('button', { name: T('home.create') })).toBeVisible();
  // Crops below the sticky header must not be covered by it.
  const unstick = () => page.addStyleTag({ content: 'header.sticky { position: static !important; }' });

  // ------------------------------------------------------------ the invented house
  let h = await api<House>(page, 'POST', '/houses', { name: `${N.house} ${theme === 'dark' ? '2' : '1'}`, insulationGrade: 'partly_renovated' });
  const hid = h.id;
  h = await api<House>(page, 'POST', `/houses/${hid}/floors`, { label: N.ground, level: 0, heightM: 2.5 });
  h = await api<House>(page, 'POST', `/houses/${hid}/floors`, { label: N.upper, level: 1, heightM: 2.5 });
  const eg = h.floors.find((f) => f.label === N.ground)!.id;
  const og = h.floors.find((f) => f.label === N.upper)!.id;
  const plan = await drawPlan(page, [N.living, N.kitchen, N.hall, N.utility]);
  const up = await page.request.fetch(`/api/v1/floors/${eg}/plan`, { method: 'PUT', data: plan, headers: { 'content-type': 'image/png' } });
  expect(up.ok(), await up.text()).toBe(true);
  await api(page, 'PATCH', `/floors/${eg}`, { scalePxPerM: 100 });
  h = await api<House>(page, 'POST', `/houses/${hid}/generators`, {
    type: 'oil',
    manufacturer: N.manufacturer,
    model: N.model,
    manualNotes: N.notes,
    floorId: eg,
    posX: 880,
    posY: 600,
  });
  const gen = h.generators[0]!.id;
  h = await api<House>(page, 'POST', `/houses/${hid}/circuits`, { name: N.underfloor, supplyLevel: 'low', slope: 0.6, shift: 0, generatorId: gen, sortOrder: 0 });
  h = await api<House>(page, 'POST', `/houses/${hid}/circuits`, { name: N.radiators, supplyLevel: 'high', slope: 1.4, shift: 0, generatorId: gen, sortOrder: 1 });
  const floorCircuit = h.circuits.find((c) => c.name === N.underfloor)!.id;
  const radCircuit = h.circuits.find((c) => c.name === N.radiators)!.id;
  const rooms: [string, string, string, number, Record<string, unknown>][] = [
    [N.living, floorCircuit, eg, 21, { posX: 320, posY: 300, polygon: [[40, 40], [600, 40], [600, 440], [40, 440]] }],
    [N.kitchen, floorCircuit, eg, 20, { posX: 780, posY: 300, polygon: [[600, 40], [960, 40], [960, 440], [600, 440]] }],
    [N.bedroom, radCircuit, og, 18, { volumeM3: 35 }],
    [N.child, radCircuit, og, 20, { volumeM3: 30 }],
    [N.bath, radCircuit, og, 22, { volumeM3: 15 }],
  ];
  for (const [name, circuitId, floorId, targetTempC, extra] of rooms) {
    h = await api<House>(page, 'POST', `/houses/${hid}/rooms`, { name, circuitId, floorId, targetTempC, sortOrder: 0, ...extra });
  }
  const room = (name: string) => h.rooms.find((r) => r.name === name)!.id;
  await api(page, 'POST', `/rooms/${room(N.living)}/emitters`, { name: `${N.loop} 1`, type: 'underfloor_loop', flowLMin: 2.5 });
  await api(page, 'POST', `/rooms/${room(N.living)}/emitters`, { name: `${N.loop} 2`, type: 'underfloor_loop', flowLMin: 2.5 });
  await api(page, 'POST', `/rooms/${room(N.kitchen)}/emitters`, { name: `${N.loop} 3`, type: 'underfloor_loop', flowLMin: 2 });
  for (const r of [N.bedroom, N.child, N.bath]) await api(page, 'POST', `/rooms/${room(r)}/emitters`, { type: 'radiator', setting: 6, scaleMax: 6 });
  h = await api<House>(page, 'POST', `/houses/${hid}/manifolds`, { name: N.manifold, circuitId: floorCircuit, floorId: eg, posX: 560, posY: 480 });
  const manifold = h.manifolds[0]!.id;
  await api(page, 'POST', `/houses/${hid}/pipe-runs`, { circuitId: floorCircuit, fromGeneratorId: gen, toManifoldId: manifold, diameterMm: 28, floorId: eg, path: [[880, 600], [880, 480], [560, 480]] });
  await api(page, 'POST', `/houses/${hid}/pipe-runs`, { circuitId: floorCircuit, fromManifoldId: manifold, toRoomId: room(N.living), diameterMm: 16, floorId: eg, path: [[560, 480], [560, 300], [320, 300]] });
  await api(page, 'POST', `/houses/${hid}/pipe-runs`, { circuitId: floorCircuit, fromManifoldId: manifold, toRoomId: room(N.kitchen), diameterMm: 16, floorId: eg, path: [[560, 480], [660, 480], [660, 300], [780, 300]] });
  for (const [r, m] of [[N.bedroom, 9], [N.child, 12], [N.bath, 6]] as const) {
    await api(page, 'POST', `/houses/${hid}/pipe-runs`, { circuitId: radCircuit, fromGeneratorId: gen, toRoomId: room(r), diameterMm: 15, estimatedLengthM: m });
  }

  // Envelope: walls of the two ground-floor rooms from their outlines (D-42)
  await api(page, 'PATCH', `/houses/${hid}/envelope`, { designOutdoorC: -8, energyCarrier: 'oil' });
  await api(page, 'PUT', `/houses/${hid}/consumption/2024`, { amount: 620 });
  await api(page, 'PUT', `/houses/${hid}/consumption/2025`, { amount: 660 });
  for (const r of [N.living, N.kitchen]) h = await api<House>(page, 'POST', `/rooms/${room(r)}/surfaces/from-outline`);
  const surface = (r: string, kind: string, edge: number | null = null) =>
    h.surfaces.find((s) => s.roomId === room(r) && s.kind === kind && s.edgeIndex === edge)!.id;
  const outside = { adjacency: 'outside', construction: 'wall_brick_30_ins12' };
  await api(page, 'PATCH', `/surfaces/${surface(N.living, 'wall', 0)}`, outside);
  await api(page, 'PATCH', `/surfaces/${surface(N.living, 'wall', 3)}`, outside);
  await api(page, 'PATCH', `/surfaces/${surface(N.living, 'wall', 2)}`, { adjacency: 'unheated_room', construction: 'wall_brick_30' });
  await api(page, 'PATCH', `/surfaces/${surface(N.living, 'floor')}`, { adjacency: 'cellar', construction: 'floor_concrete_20' });
  await api(page, 'PATCH', `/surfaces/${surface(N.kitchen, 'wall', 0)}`, outside);
  await api(page, 'PATCH', `/surfaces/${surface(N.kitchen, 'wall', 1)}`, outside);
  await api(page, 'PATCH', `/surfaces/${surface(N.kitchen, 'floor')}`, { adjacency: 'cellar', construction: 'floor_concrete_20' });
  for (const [wall, area] of [[surface(N.living, 'wall', 0), 3.2], [surface(N.living, 'wall', 3), 2], [surface(N.kitchen, 'wall', 0), 1.6]] as const) {
    await api(page, 'POST', `/rooms/${h.surfaces.find((s) => s.id === wall)!.roomId}/surfaces`, { kind: 'window', parentId: wall, areaM2: area, construction: 'window_double_lowe' });
  }

  // ------------------------------------------------------------ house page
  await page.goto(`/haus/${hid}`);
  await unstick();
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toBeVisible();
  await shot(page, lang, 'house-areas', page.locator('main > div > div').first(), theme);
  await shot(page, lang, 'house-rooms', card(T('house.rooms')), theme);
  await shot(page, lang, 'house-circuits', card(T('house.circuits')), theme);
  await page.getByRole('button', { name: T('house.edit') }).click();
  await shot(page, lang, 'house-generator', card(T('house.generator')), theme);
  await shot(page, lang, 'sharing', card(T('sharing.title')), theme);
  await page.getByRole('button', { name: T('house.editDone') }).click();

  // ------------------------------------------------------------ balancing process
  await page.getByRole('button', { name: T('house.newProcess') }).click();
  await expect(page.getByText(T('process.checklistTitle'))).toBeVisible();
  const pid = page.url().split('/').at(-1)!;
  await unstick();
  await shot(page, lang, 'process-checklist', card(T('process.checklistTitle')), theme);
  await api(page, 'POST', `/processes/${pid}/thermostats-opened`);
  // Settling (D-06, D-17) would take three days: move the start back instead of waiting.
  const sql = postgres(process.env.E2E_DATABASE_URL!, { max: 1 });
  await sql`UPDATE balancing_processes SET thermostats_opened_at = now() - interval '4 days', started_at = now() - interval '4 days' WHERE id = ${pid}`;
  await sql.end();
  const day = 24 * 3600 * 1000;
  await api(page, 'POST', `/processes/${pid}/readings`, { id: randomUUID(), tempC: 3, recordedAt: new Date(Date.now() - 2 * day).toISOString() });
  await api(page, 'POST', `/processes/${pid}/readings`, { id: randomUUID(), tempC: 2 });
  const feedback: [string, string][] = [[N.living, 'perfect'], [N.kitchen, 'too_warm'], [N.bedroom, 'too_warm'], [N.child, 'perfect'], [N.bath, 'perfect']];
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
  await expect(card(T('due.title'))).toBeVisible();
  await shot(page, lang, 'start-due', card(T('due.title')), theme);

  await page.goto(`/abgleich/${pid}`);
  await unstick();
  await expect(page.getByText(T('process.gate.released.title'))).toBeVisible();
  await shot(page, lang, 'process-weather', card(T('process.weather')), theme);
  const radiators = card(N.radiators);
  await expect(radiators.getByText(T('process.recommendation'))).toBeVisible();
  await shot(page, lang, 'process-circuit', radiators, theme);
  await shot(page, lang, 'process-rooms', card(T('process.rooms')), theme);
  await radiators.getByRole('button', { name: T('process.applyChange') }).first().click();
  await expect(card(T('process.log')).getByText(T('process.rollback')).first()).toBeVisible();
  await shot(page, lang, 'process-log', card(T('process.log')), theme);

  // ------------------------------------------------------------ plans
  await page.goto(`/haus/${hid}/plan`);
  await unstick();
  const egCard = card(N.ground);
  await expect(egCard.getByRole('img').or(egCard.locator('svg')).first()).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, lang, 'plan-editor', egCard, theme);
  await shot(page, lang, 'plan-lengths', card(T('plan.lengths')), theme);
  await shot(page, lang, 'plan-floors', card(T('plan.floors')), theme);

  // ------------------------------------------------------------ envelope
  await page.goto(`/haus/${hid}/huelle`);
  await unstick();
  await shot(page, lang, 'envelope-result', card(T('envelope.result')), theme);
  const wohnen = page.locator('details').filter({ has: page.locator('summary', { hasText: N.living }) });
  await wohnen.locator('summary').click();
  await shot(page, lang, 'envelope-room', wohnen, theme);
  await page.getByRole('button', { name: T('house.edit') }).click();
  await wohnen.getByRole('button', { name: T('envelope.edgeLength', { n: 1, length: '5.60 m' }) }).click();
  const wall = wohnen.locator('li').filter({ has: page.getByRole('form', { name: `${T('envelope.surfaceKind.wall')}, ${T('envelope.edge', { n: 1 })}`, exact: true }) }).first();
  await expect(wall).toBeVisible();
  await shot(page, lang, 'envelope-wall', wall, theme);
  await page.getByRole('button', { name: T('house.editDone') }).click();
  await shot(page, lang, 'envelope-consumption', card(T('envelope.consumption')), theme);

  // ------------------------------------------------------------ summary
  await page.goto(`/haus/${hid}/zusammenfassung`);
  await unstick();
  await shot(page, lang, 'summary-curves', card(T('house.circuits')), theme);
  await shot(page, lang, 'summary-heatload', card(T('envelope.title')), theme);
});
