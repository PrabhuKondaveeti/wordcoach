# Word Coach

A small installable web app for building spoken English: a word of the day, spaced review of words you collect, and one-minute speaking practice with a filler-word counter. It runs from GitHub Pages and installs on an iPhone from Safari, so you don't need the App Store, Xcode or the $99 Apple developer account. A free daily push notification comes from GitHub Actions.

## Features

- **Today:** a word of the day with its meaning, when to use it, an example sentence, and a "Hear it used" link to real clips on YouGlish.
- **Pronunciation:** every word has 🔊 **Hear it** and 🐢 **Slowly** buttons (the phone's American voice), a **Sounds like** spelling with the stressed syllable in capitals (e.g. *dih-LEM-uh*), and 🔊 **Hear the sentence**. 🎤 **Say it** listens to you and shows what it heard, with a ✓ when it matches. If live listening isn't available, it falls back to the keyboard microphone.
- **Words:** add any word or phrase you hear, in a show or a meeting, together with the line it came from. The app looks it up in the free Dictionary API (meaning, example, pronunciation audio). Phrases the dictionary doesn't know, like "circle back", ask you to type the meaning.
- **Review:** spaced repetition. A new word comes back the next day. Each "Got it" pushes it further out (3, 7, 14, 30 and then 90 days). "Again" brings it back tomorrow.
- **Speak:** a topic prompt, recording with playback, and a transcript. Analyze counts fillers ("um", "uh", "you know", "like"...) and highlights them. "Copy for Claude" copies the transcript with a coaching prompt to paste into Claude.
- **Daily notification:** a GitHub Actions job sends the word of the day to your phone every evening.
- **Backup:** words are stored only on your phone, so export a backup now and then.

## Setup (about 15 minutes, all free)

### 1. Create the repo
Create a **public** GitHub repo named `wordcoach`. GitHub Pages is free only for public repos, and secrets stay hidden either way. Then push these files:

```bash
cd wordcoach
git init && git add . && git commit -m "Word Coach app"
git branch -M main
git remote add origin https://github.com/PrabhuKondaveeti/wordcoach.git
git push -u origin main
```

### 2. Make your push keys (on your laptop)
```bash
npx web-push generate-vapid-keys
```
This prints a **public key** and a **private key**.

- Paste the **public** key into `config.js`, then commit and push.
- **Never** put the private key in any file. It only goes in GitHub secrets (next step).

### 3. Add GitHub secrets
Go to the repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Value |
|---|---|
| `VAPID_PUBLIC_KEY` | the public key from step 2 |
| `VAPID_PRIVATE_KEY` | the private key from step 2 |
| `VAPID_SUBJECT` | `mailto:` followed by your email, e.g. `mailto:you@example.com` |

You'll add `PUSH_SUBSCRIPTION` in step 6.

### 4. Turn on GitHub Pages
Repo → **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save**. After a minute the app is live at `https://prabhukondaveeti.github.io/wordcoach/`.

### 5. Install it on your iPhone
1. Open that link in **Safari** (it has to be Safari).
2. Tap **Share → Add to Home Screen → Add**.
3. Open Word Coach **from the home screen icon**. iPhone notifications only work when the app is opened this way (iOS 16.4 or later).

### 6. Turn on notifications
1. In the app, go to **Settings → Enable notifications → Allow**.
2. Tap **Copy subscription**.
3. Add it as a new GitHub secret named `PUSH_SUBSCRIPTION`. You can do this on github.com from your phone, or send it to your laptop with Notes or AirDrop.

### 7. Test it
Go to the repo's **Actions** tab, then **Daily word notification**, then **Run workflow**. A notification should arrive within a few seconds. After that, it runs every evening by itself.

## Good to know

- **Notification time:** about 7:47 PM Central in winter and 8:47 PM in summer, because GitHub's schedule uses UTC. GitHub can run it a few minutes late. To change the time, edit the `cron` line in `.github/workflows/daily-word.yml`.
- **Notification stopped?** iPhone sometimes expires subscriptions, and the workflow then fails with "Subscription has expired". Tap **Enable notifications** again and update the `PUSH_SUBSCRIPTION` secret.
- **Transcript empty?** Live speech-to-text doesn't always work in home-screen apps. Tap the transcript box and use the **microphone on the iPhone keyboard** instead. iPhone dictation also removes many "um"s and "uh"s, so listen to your recording as well.
- **Your data:** words and practice history are stored only on your phone (browser storage). Deleting the app or clearing Safari data erases them, so use **Settings → Export backup**.
- **Updating the app:** after changing files, change `CACHE = 'word-coach-v1'` in `sw.js` (to `v2` and so on) so phones pick up the new version.
- **Your own word list:** add or edit entries in `words.json`. The app and the notification use the same file and pick the same word each day.

## Run and test locally

```bash
npm install
npx playwright install chromium webkit
npm start          # http://localhost:4173
npm test           # Playwright tests: iPhone (WebKit) and desktop Chrome
```

### What the tests cover (`tests/`)
- **`pronunciation.spec.js`:** read-aloud (normal and slow), Say it match and mismatch, keyboard fallback, and pronunciation on the review card and word list (speech APIs are stubbed).
- **`app.spec.js`:** functional end-to-end tests. They cover the word of the day, dictionary lookup (with the API mocked using `page.route`), the manual meaning fallback, duplicate prevention, the spaced-review scheduling ("Got it" and "Again"), filler counting and highlighting, and HTML escaping of typed transcripts.
- **`accessibility.spec.js`:** an automated accessibility scan of every screen with `@axe-core/playwright` against WCAG 2.1 A/AA rules.

The **Tests** workflow runs both on every push and pull request.

## Project structure

```
index.html            App screens (Today, Review, Words, Speak, Settings)
style.css             Styles, light and dark mode
app.js                App logic (storage, review scheduling, lookup, recording, push subscribe)
sw.js                 Service worker: offline cache, push and notification click
manifest.webmanifest  Makes it installable
config.js             Your public VAPID key
words.json            Built-in word list (word of the day)
icons/                App icons
scripts/send-push.js  Sends the daily notification (run by GitHub Actions)
scripts/serve.js      Local static server for development and tests
.github/workflows/    daily-word.yml (notification) and tests.yml (CI)
tests/                Playwright functional and accessibility tests
```
