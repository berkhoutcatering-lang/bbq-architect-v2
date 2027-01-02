import { expect, test } from '@playwright/test';

/* De app ververst zichzelf één keer bij een allereerste bezoek; dat breekt anders midden in de proef in. */
test.use({ serviceWorkers: 'block' });

test('oude bestelling afsluiten: zelf een bon kiezen, één keer boeken, en weer los te maken', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    expect((await page.goto('/e2e-test/afsluiten', { waitUntil: 'load' }))?.status()).toBe(200);
    const vak = page.getByRole('region', { name: 'Kassabon bij HB-TEST-1' });
    const knop = (name: string) => vak.getByRole('button', { name, exact: true });
    await expect(page.getByRole('button', { name: 'Kassabon koppelen' })).toHaveCount(1);
    await knop('Kassabon koppelen').click();
    await expect(vak).toContainText('2 bonnen hebben precies dit bedrag');
    await expect(vak.getByRole('listitem')).toHaveCount(2);
    await expect(knop('Ja, koppel')).toHaveCount(0);
    await knop('Andere bonnen (1)').click();
    await expect(vak.getByRole('listitem')).toHaveCount(3);
    await knop('Kies bon T1-000002').click();
    await expect(vak.getByRole('group')).toContainText('geen omzet bij');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await knop('Nee').click();
    await knop('Kies bon T1-000001').click();
    await knop('Ja, koppel').dblclick();
    const melding = page.locator('.wb-melding');
    await expect(melding).toContainText('afgesloten met kassabon T1-000001');
    await expect(melding).toContainText('Tel nog na: Rode wijn');
    await expect(page.getByText('Keer gekoppeld: 1', { exact: true })).toBeVisible();
    await knop('Kassabon losmaken').click();
    await knop('Ja, maak los').click();
    await expect(melding).toContainText('staat weer open');
    await expect(knop('Kassabon koppelen')).toBeVisible();
});
