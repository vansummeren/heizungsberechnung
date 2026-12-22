import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

// D-47: export a house as a file and import it again. The round trip of every table is
// covered in apps/server/test/transfer.test.ts; this is the way through the page.
test('move a house with a file', async ({ page }, info) => {
  await page.goto('/');
  await page.getByRole('link', { name: /anmelden/i }).or(page.getByRole('button', { name: /anmelden/i })).first().click();
  const house = `Umzug ${info.project.name} ${Date.now()}`;
  await page.getByLabel('Bezeichnung').fill(house);
  await page.getByRole('button', { name: 'Haus anlegen' }).click();
  await expect(page.getByRole('heading', { name: house })).toBeVisible();

  await page.goto('/');
  await page.getByRole('link', { name: 'Daten umziehen' }).click();
  await expect(page.getByRole('checkbox', { name: house })).toBeChecked();
  // Only this house: the test account has others from earlier tests
  for (const box of await page.getByRole('checkbox').all()) await box.uncheck();
  await expect(page.getByRole('button', { name: 'Umzugsdatei herunterladen' })).toBeDisabled();
  await page.getByRole('checkbox', { name: house }).check();
  const started = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Umzugsdatei herunterladen' }).click();
  const saved = await started;
  expect(saved.suggestedFilename()).toMatch(/^heizungsabgleich-umzug-\d{4}-\d\d-\d\d\.json$/);
  const buffer = await readFile(await saved.path());

  const input = page.getByLabel('Umzugsdatei', { exact: true });
  await input.setInputFiles({ name: 'plan.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(page.getByText('Das ist keine Umzugsdatei.', { exact: false })).toBeVisible();

  await input.setInputFiles({ name: 'umzug.json', mimeType: 'application/json', buffer });
  await expect(page.getByText('0 Räume · 0 Pläne · 0 Abgleiche')).toBeVisible();
  await expect(page.getByText('Ein Haus mit diesem Namen gibt es hier schon.', { exact: false })).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/transfer-${info.project.name}.png`, fullPage: true });
  await page.getByRole('button', { name: 'Importieren' }).click();
  await expect(page.getByText('Importiert:')).toBeVisible();
  await page.getByRole('link', { name: house }).click();
  await expect(page).toHaveURL(/\/haus\//);
  await expect(page.getByRole('heading', { name: house })).toBeVisible();
});
