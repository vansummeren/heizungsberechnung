import { expect, test } from '@playwright/test';

// D-45: language and theme in the settings menu (gear), kept on the device.

test('settings: English, the Christmas theme, and back', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  // The login screen has the menu too, so the language can be changed before signing in.
  await page.goto('/');
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  const menu = page.getByRole('dialog', { name: 'Einstellungen' });
  await menu.getByRole('radio', { name: 'English' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Create house' })).toBeVisible();

  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('radio', { name: 'Christmas' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'christmas');
  await expect(page.locator('.snow')).toBeAttached();
  await expect(settings.getByRole('radio', { name: 'Christmas' })).toHaveAttribute('aria-checked', 'true');

  // Both choices survive a reload.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Create house' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'christmas');

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('radio', { name: 'Deutsch' }).click();
  const menuDe = page.getByRole('dialog', { name: 'Einstellungen' });
  await menuDe.getByRole('radio', { name: 'Wie System' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./);
  await expect(page.locator('.snow')).not.toBeAttached();
  await page.keyboard.press('Escape');
  await expect(menuDe).toBeHidden();
  await expect(page.getByRole('button', { name: 'Haus anlegen' })).toBeVisible();

  expect(errors).toEqual([]);
});
