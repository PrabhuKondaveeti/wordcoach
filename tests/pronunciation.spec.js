const { test, expect } = require('@playwright/test');

// Stubs the phone's speech features so tests are repeatable:
// - speechSynthesis records what would be spoken
// - SpeechRecognition "hears" whatever window.__heard is set to
async function stubSpeech(page, { recognition = true } = {}) {
  await page.addInitScript((withRec) => {
    window.__spoken = [];
    const synth = {
      speak: (u) => window.__spoken.push({ text: u.text, rate: u.rate, lang: u.lang }),
      cancel: () => {},
      getVoices: () => [],
      addEventListener: () => {},
    };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    window.SpeechSynthesisUtterance = function (text) { this.text = text; };
    window.__heard = [];
    window.__played = [];
    HTMLMediaElement.prototype.play = function () {
      window.__played.push({ src: this.src, rate: this.playbackRate });
      setTimeout(() => this.onended && this.onended(), 10);
      return Promise.resolve();
    };
    if (withRec) {
      window.SpeechRecognition = function () {
        this.start = () => setTimeout(() => {
          const alts = window.__heard.map((t) => ({ transcript: t }));
          if (alts.length) this.onresult({ results: [Object.assign(alts, { length: alts.length })] });
          this.onend();
        }, 20);
        this.abort = () => {};
        this.stop = () => {};
      };
    } else {
      delete window.SpeechRecognition;
      delete window.webkitSpeechRecognition;
    }
  }, recognition);
}

test.beforeEach(async ({ page }) => {
  await page.route('https://api.dictionaryapi.dev/**', (r) => r.fulfill({ status: 404, json: {} }));
});

test('plays the recorded MP3 when the dictionary has one, slower for "Slowly"', async ({ page }) => {
  await stubSpeech(page);
  await page.unroute('https://api.dictionaryapi.dev/**');
  await page.route('https://api.dictionaryapi.dev/**', (r) => r.fulfill({
    json: [{ word: 'x', phonetic: '/x/', phonetics: [{ text: '/x/', audio: 'https://example.com/word.mp3' }], meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'd' }] }] }],
  }));
  await page.goto('/');
  const isSingle = !/\s/.test((await page.locator('#wotd-word').textContent()).trim());
  test.skip(!isSingle, "today's word is a phrase; the dictionary has no audio for phrases");
  await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage.getItem('wordcoach.phon') || ''))).toContain('word.mp3');
  await page.locator('#wotd-speak').click();
  await page.locator('#wotd-slow').click();
  const played = await page.evaluate(() => window.__played);
  expect(played.map((p) => p.src)).toEqual(['https://example.com/word.mp3', 'https://example.com/word.mp3']);
  expect(played[1].rate).toBeLessThan(played[0].rate);
  expect(await page.evaluate(() => window.__spoken.length)).toBe(0);
});

test('word of the day shows "sounds like" and reads the word aloud, normal and slow', async ({ page }) => {
  await stubSpeech(page);
  await page.goto('/');
  const word = (await page.locator('#wotd-word').textContent()).trim();
  await expect(page.locator('#wotd-sounds')).toContainText('Sounds like:');

  await page.locator('#wotd-speak').click();
  await page.locator('#wotd-slow').click();
  await page.locator('#wotd-example-speak').click();

  const spoken = await page.evaluate(() => window.__spoken);
  expect(spoken[0]).toMatchObject({ text: word, lang: 'en-US' });
  expect(spoken[1].text).toBe(word);
  expect(spoken[1].rate).toBeLessThan(spoken[0].rate);
  expect(spoken[2].text.length).toBeGreaterThan(word.length); // the example sentence
});

test('"Say it" confirms a correct pronunciation', async ({ page }) => {
  await stubSpeech(page);
  await page.goto('/');
  const word = (await page.locator('#wotd-word').textContent()).trim();
  await page.evaluate((w) => { window.__heard = [w]; }, word);
  await page.locator('#wotd-say').click();
  await expect(page.locator('#wotd-result')).toHaveText(`✓ Nice! I heard "${word}".`);
});

test('"Say it" shows what was heard when it does not match', async ({ page }) => {
  await stubSpeech(page);
  await page.goto('/');
  await page.evaluate(() => { window.__heard = ['fast']; });
  await page.locator('#wotd-say').click();
  await expect(page.locator('#wotd-result')).toHaveText('I heard "fast". Tap 🐢 Slowly, listen, then try again.');
});

test('"Say it" accepts any of the alternatives the phone heard', async ({ page }) => {
  await stubSpeech(page);
  await page.goto('/');
  const word = (await page.locator('#wotd-word').textContent()).trim();
  await page.evaluate((w) => { window.__heard = ['something else', w]; }, word);
  await page.locator('#wotd-say').click();
  await expect(page.locator('#wotd-result')).toHaveClass(/good/);
});

test('without speech recognition, falls back to keyboard dictation', async ({ page }) => {
  await stubSpeech(page, { recognition: false });
  await page.goto('/');
  const word = (await page.locator('#wotd-word').textContent()).trim();
  await page.locator('#wotd-say').click();
  await expect(page.locator('#wotd-typed')).toBeVisible();
  await page.locator('#wotd-typed').fill(word.toUpperCase());
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.locator('#wotd-result')).toHaveClass(/good/);
});

test('review card and word list have pronunciation buttons', async ({ page }) => {
  await stubSpeech(page);
  await page.unroute('https://api.dictionaryapi.dev/**');
  await page.route('https://api.dictionaryapi.dev/**', (r) => r.fulfill({ json: [{ word: 'resilient', phonetic: '/rɪˈzɪliənt/', meanings: [] }] }));
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      const d = new Date(); const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      localStorage.setItem('wordcoach.v1', JSON.stringify({ words: [{ id: 'a', word: 'resilient', meaning: 'Able to recover.', stage: 0, due: iso, added: iso }], sessions: [] }));
      sessionStorage.setItem('seeded', '1');
    }
  });
  await page.goto('/#review');
  await expect(page.locator('#rv-sounds')).toHaveText('Sounds like: /rɪˈzɪliənt/'); // looked up from the dictionary
  await page.locator('#rv-speak').click();

  await page.goto('/#words');
  await page.locator('#word-list summary', { hasText: 'resilient' }).click();
  await page.getByRole('button', { name: 'Hear it: resilient' }).click();
  const spoken = await page.evaluate(() => window.__spoken.map((s) => s.text));
  expect(spoken).toEqual(['resilient', 'resilient']); // once from the review card, once from the word list
});
