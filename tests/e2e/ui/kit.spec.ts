// What only Chromium can say of the kit's components, on the page that has them all.
import { test, expect } from '@apackdev/tools/testing';
import { onTheKitsPage } from '../kits-page.ts';

// Left to itself, Chromium shows nearly any focus that a script gives
test('what opened over the page gives the focus back to its button, shown to whoever uses the keys and not to the mouse', async ({
  appPage: page,
}) => {
  await onTheKitsPage(page, async () => {
    const openers = await page.locator('button:is([aria-haspopup], [role="combobox"]):enabled').all();
    // Those of a dialog say nothing of what they open
    openers.push(page.getByRole('button', { name: 'Dangerous' }), page.getByRole('button', { name: 'Show a picture' }));
    expect(openers.length).toBeGreaterThan(8);

    const opened = page.locator(':is([role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"])[data-state="open"]');
    for (const opener of openers) {
      const isShownAfter = async (open: () => Promise<void>) => {
        await open();
        await expect(opened).toHaveCount(1);
        await page.keyboard.press('Escape');
        await expect(opened).toHaveCount(0);
        await expect(opener).toBeFocused();
        return opener.evaluate((element) => element.matches(':focus-visible'));
      };
      const name = await opener.evaluate((element) => element.getAttribute('aria-label') ?? element.textContent);
      expect({ name, isShown: await isShownAfter(() => opener.click()) }).toEqual({ name, isShown: false });

      // Escape alone doesn't count as going about the page with the keys
      await page.keyboard.press('Tab');
      await opener.focus();
      expect({ name, isShown: await isShownAfter(() => page.keyboard.press('Enter')) }).toEqual({ name, isShown: true });
    }
  });
});
