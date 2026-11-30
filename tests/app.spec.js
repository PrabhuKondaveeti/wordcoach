const { test, expect } = require('@playwright/test');

const DICT = 'https://api.dictionaryapi.dev/api/v2/entries/en/**';

function iso(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function seed(page, state) {
  await page.addInitScript((s) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('wordcoach.v1', JSON.stringify(s));
      sessionStorage.setItem('seeded', '1');
    }
  }, state);
}

const tab = (page, name) => page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: new RegExp(`^${name}`) });

test.describe('Today', () => {
  test('shows the word of the day and adds it to my words', async ({ page }) => {
    await page.goto('/');
    const word = page.locator('#wotd-word');
    await expect(word).not.toBeEmpty();
    const text = await word.textContent();

    await page.getByRole('button', { name: 'Add to my words' }).click();
    await expect(page.getByRole('button', { name: 'In my words' })).toBeDisabled();
    await expect(page.locator('#stat-total')).toHaveText('1');

    await tab(page, 'Words').click();
    await expect(page.locator('#word-list summary')).toHaveText([text]);
  });
});

test.describe('Add word', () => {
  test('looks a word up in the dictionary', async ({ page }) => {
    await page.route(DICT, (route) => route.fulfill({
      json: [{
        word: 'resilient',
        phonetic: '/rɪˈzɪliənt/',
        phonetics: [{ text: '/rɪˈzɪliənt/', audio: 'https://example.com/resilient.mp3' }],
        meanings: [{ partOfSpeech: 'adjective', definitions: [{ definition: 'Able to recover quickly.', example: 'A resilient team.' }] }],
      }],
    }));
    await page.goto('/#words');
    await page.getByLabel('Word or phrase').fill('resilient');
    await page.getByLabel('The line where you heard it (optional)').fill('She is more resilient than she looks.');
    await page.getByRole('button', { name: 'Look up and add' }).click();

    await expect(page.locator('#add-msg')).toHaveText(/Added "resilient"/);
    await page.locator('#word-list summary', { hasText: 'resilient' }).click();
    await expect(page.locator('#word-list')).toContainText('(adjective) Able to recover quickly.');
    await expect(page.locator('#word-list')).toContainText('You heard: "She is more resilient than she looks."');
  });

  test('asks for a meaning when the dictionary has no entry', async ({ page }) => {
    await page.route(DICT, (route) => route.fulfill({ status: 404, json: { title: 'No Definitions Found' } }));
    await page.goto('/#words');
    await page.getByLabel('Word or phrase').fill('circle back');
    await page.getByRole('button', { name: 'Look up and add' }).click();

    await expect(page.locator('#add-msg')).toContainText("Couldn't find");
    await expect(page.getByLabel('Meaning')).toBeFocused();
    await page.getByLabel('Meaning').fill('To return to a topic later.');
    await page.getByRole('button', { name: 'Save word' }).click();

    await expect(page.locator('#add-msg')).toHaveText(/Added "circle back"/);
    await expect(page.locator('#word-list summary')).toHaveText(['circle back']);
  });

  test('does not add the same word twice', async ({ page }) => {
    await seed(page, { words: [{ id: 'a', word: 'dilemma', meaning: 'x', stage: 0, due: iso(1), added: iso(0) }], sessions: [] });
    await page.goto('/#words');
    await page.getByLabel('Word or phrase').fill('Dilemma');
    await page.getByRole('button', { name: 'Look up and add' }).click();
    await expect(page.locator('#add-msg')).toHaveText('"Dilemma" is already in your words.');
  });
});

test.describe('Review', () => {
  test('moves a word forward on "Got it" and finishes the session', async ({ page }) => {
    await seed(page, {
      words: [
        { id: 'a', word: 'dilemma', meaning: 'A hard choice.', example: 'I am in a dilemma.', stage: 0, due: iso(0), added: iso(-1) },
        { id: 'b', word: 'later', meaning: 'Not due yet.', stage: 1, due: iso(3), added: iso(-1) },
      ],
      sessions: [],
    });
    await page.goto('/');
    await expect(page.locator('#due-summary')).toHaveText('1 word to review today.');
    await page.getByRole('button', { name: 'Start review' }).click();

    await expect(page.locator('#rv-word')).toHaveText('dilemma');
    await expect(page.locator('#rv-meaning')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Play pronunciation' })).toBeHidden();
    await page.getByRole('button', { name: 'Show meaning' }).click();
    await expect(page.getByRole('button', { name: 'Show meaning' })).toBeHidden();
    await expect(page.locator('#rv-meaning')).toHaveText('A hard choice.');
    await page.getByRole('button', { name: 'Got it' }).click();

    await expect(page.getByText('All done for today.')).toBeVisible();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('wordcoach.v1')).words.find((w) => w.id === 'a'));
    expect(saved.stage).toBe(1);
    expect(saved.due).toBe(iso(3));
  });

  test('"Again" resets the word to tomorrow', async ({ page }) => {
    await seed(page, { words: [{ id: 'a', word: 'apt', meaning: 'Suitable.', stage: 3, due: iso(0), added: iso(-20) }], sessions: [] });
    await page.goto('/#review');
    await page.getByRole('button', { name: 'Show meaning' }).click();
    await page.getByRole('button', { name: 'Again' }).click();
    await expect(page.getByText('All done for today.')).toBeVisible();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('wordcoach.v1')).words[0]);
    expect(saved).toMatchObject({ stage: 0, due: iso(1) });
  });
});

test.describe('Speak', () => {
  test('counts and highlights filler words', async ({ page }) => {
    await page.goto('/#speak');
    await page.getByLabel('Transcript').fill('Um, so yesterday I, uh, finished the regression run and, you know, logged two defects.');
    await page.getByRole('button', { name: 'Analyze' }).click();

    await expect(page.locator('#r-fillers')).toHaveText('3');
    await expect(page.locator('#r-permin')).toHaveText('–'); // typed, not recorded
    await expect(page.locator('#r-breakdown')).toContainText('"um" ×1');
    await expect(page.locator('#r-breakdown')).toContainText('"uh" ×1');
    await expect(page.locator('#r-breakdown')).toContainText('"you know" ×1');
    await expect(page.locator('#r-marked mark')).toHaveCount(3);
    await expect(page.locator('#history li').first()).toContainText('3 fillers');
  });

  test('escapes typed HTML in the highlighted transcript', async ({ page }) => {
    await page.goto('/#speak');
    await page.getByLabel('Transcript').fill('<img src=x onerror=alert(1)> um');
    await page.getByRole('button', { name: 'Analyze' }).click();
    await expect(page.locator('#r-marked img')).toHaveCount(0);
    await expect(page.locator('#r-marked')).toContainText('<img src=x onerror=alert(1)>');
  });
});
