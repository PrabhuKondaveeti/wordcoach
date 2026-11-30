// Sends today's "word of the day" push notification to your phone.
// Run by .github/workflows/daily-word.yml. All keys come from GitHub secrets.
const fs = require('fs');
const path = require('path');
const webpush = require('web-push');

const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, PUSH_SUBSCRIPTION } = process.env;

function fail(msg) {
  console.error(`::error::${msg}`);
  process.exit(1);
}

if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) fail('Missing VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY secret.');
if (!VAPID_SUBJECT || !/^(mailto:|https:)/.test(VAPID_SUBJECT)) fail('VAPID_SUBJECT secret must look like mailto:you@example.com');
if (!PUSH_SUBSCRIPTION) fail('Missing PUSH_SUBSCRIPTION secret. Copy it from the app: Settings → Copy subscription.');

let subs;
try {
  const parsed = JSON.parse(PUSH_SUBSCRIPTION);
  subs = Array.isArray(parsed) ? parsed : [parsed];
} catch (e) {
  fail('PUSH_SUBSCRIPTION is not valid JSON. Copy it again from the app.');
}

// Same word-of-the-day formula as app.js, using Central time.
const dateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
const [y, m, d] = dateStr.split('-').map(Number);
const dayNumber = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
const words = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'words.json'), 'utf8'));
const word = words[dayNumber % words.length];

const payload = JSON.stringify({
  title: `Word of the day: ${word.word}`,
  body: `${word.meaning} Tap to review and practise.`,
  url: './#today',
});

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

(async () => {
  let failed = 0;
  for (const [i, sub] of subs.entries()) {
    try {
      await webpush.sendNotification(sub, payload, { TTL: 60 * 60 * 12 });
      console.log(`Sent "${word.word}" to subscription ${i + 1}.`);
    } catch (err) {
      failed++;
      if (err.statusCode === 404 || err.statusCode === 410) {
        console.error(`::error::Subscription ${i + 1} has expired. Open the app, tap Enable notifications, and update the PUSH_SUBSCRIPTION secret.`);
      } else {
        console.error(`::error::Subscription ${i + 1} failed (${err.statusCode || 'no status'}): ${err.body || err.message}`);
      }
    }
  }
  if (failed) process.exit(1);
})();
