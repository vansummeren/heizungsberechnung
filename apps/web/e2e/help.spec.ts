import { expect, test } from '@playwright/test';

// D-44: the manual opens from the header, a chapter shows its pictures in the current
// theme, and the "?" beside a page title leads to the chapter for that page.

test('manual: contents, chapter and help link from a page', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/');
  await page.getByRole('link', { name: /anmelden/i }).or(page.getByRole('button', { name: /anmelden/i })).first().click();
  await expect(page.getByRole('button', { name: 'Haus anlegen' })).toBeVisible();

  await page.getByRole('banner').getByRole('link', { name: 'Hilfe' }).click();
  await expect(page).toHaveURL(/\/hilfe$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Hilfe' })).toBeVisible();

  await page.getByRole('link', { name: /Pläne und Leitungsnetz/ }).first().click();
  await expect(page).toHaveURL(/\/hilfe\/plaene$/);
  await page.getByRole('navigation', { name: 'In diesem Kapitel' }).getByRole('link', { name: /Massstab/ }).click();
  await expect(page).toHaveURL(/\/hilfe\/plaene#massstab$/);

  // Only the picture for the current theme is shown, and it has loaded.
  const theme = info.project.name.endsWith('dark') ? 'dark' : 'light';
  const shot = page.locator(`img.shot-${theme}`).first();
  await shot.scrollIntoViewIfNeeded();
  await expect(shot).toBeVisible();
  await expect.poll(() => shot.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator(`img.shot-${theme === 'dark' ? 'light' : 'dark'}`).first()).toBeHidden();

  // A page's "?" opens its chapter.
  const res = await page.request.post('/api/v1/houses', { data: { name: `Hilfe ${info.project.name} ${Date.now()}`, insulationGrade: null } });
  const house = (await res.json()) as { id: string };
  await page.goto(`/haus/${house.id}/huelle`);
  await page.getByRole('link', { name: 'Hilfe zu diesem Bereich' }).click();
  await expect(page).toHaveURL(/\/hilfe\/huelle$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  expect(errors).toEqual([]);
});
