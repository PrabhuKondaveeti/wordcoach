const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

// Scan every screen against WCAG 2.1 A and AA rules.
for (const screen of ['today', 'review', 'words', 'speak', 'settings']) {
  test(`${screen} screen has no WCAG 2.1 AA violations`, async ({ page }) => {
    await page.goto(`/#${screen}`);
    await expect(page.locator(`#tab-${screen}`)).toBeVisible();

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();

    const summary = results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length} element(s))`);
    expect(summary, summary.join('\n')).toEqual([]);
  });
}
