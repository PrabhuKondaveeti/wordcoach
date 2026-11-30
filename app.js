'use strict';

/* ---------- Storage ---------- */
const STORE_KEY = 'wordcoach.v1';
// Days until the next review after each "Got it". Stage 0 = new word (reviewed tomorrow).
const INTERVALS = [1, 3, 7, 14, 30, 90];
const LEARNED_STAGE = 4; // reviewed correctly 4 times (through the 14-day gap)

function emptyState() { return { words: [], sessions: [] }; }

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return emptyState();
    const s = JSON.parse(raw);
    return { words: Array.isArray(s.words) ? s.words : [], sessions: Array.isArray(s.sessions) ? s.sessions : [] };
  } catch (e) {
    return emptyState();
  }
}

let state = loadState();

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch (e) {
    toast('Could not save on this device.');
  }
}

/* ---------- Dates ---------- */
function isoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function today() { return isoDate(new Date()); }
function addDays(n) { const d = new Date(); d.setDate(d.getDate() + n); return isoDate(d); }
// Same formula as scripts/send-push.js so the notification and the app show the same word.
function dayNumber(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

/* ---------- Helpers ---------- */
const $ = (id) => document.getElementById(id);
function el(tag, props = {}, children = []) {
  const n = document.createElement(tag);
  Object.assign(n, props);
  for (const c of [].concat(children)) if (c != null) n.append(c);
  return n;
}
let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2500);
}
function norm(w) { return w.trim().toLowerCase().replace(/\s+/g, ' '); }
function findWord(w) { return state.words.find((x) => norm(x.word) === norm(w)); }
function youglish(w) { return `https://youglish.com/pronounce/${encodeURIComponent(w)}/english/us`; }
function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    // Fallback for browsers without clipboard permission.
    const ta = el('textarea', { value: text });
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    ta.remove();
    return ok;
  }
}

/* ---------- Tabs ---------- */
const TABS = ['today', 'review', 'words', 'speak', 'settings'];
function showTab(name) {
  if (!TABS.includes(name)) name = 'today';
  for (const t of TABS) $(`tab-${t}`).hidden = t !== name;
  document.querySelectorAll('.tabs button').forEach((b) => {
    if (b.dataset.tab === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (location.hash !== `#${name}`) history.replaceState(null, '', `#${name}`);
  if (name === 'today') renderToday();
  if (name === 'review') startReview();
  if (name === 'words') renderWords();
  if (name === 'speak') renderHistory();
  if (name === 'settings') renderPushStatus();
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
window.addEventListener('hashchange', () => showTab(location.hash.slice(1)));

/* ---------- Built-in words ---------- */
let builtin = [];
async function loadBuiltin() {
  try {
    const res = await fetch('./words.json');
    builtin = await res.json();
  } catch (e) {
    builtin = [];
  }
}
function wordOfTheDay() {
  if (!builtin.length) return null;
  return builtin[dayNumber(today()) % builtin.length];
}

/* ---------- Add / update words ---------- */
function addWord(data) {
  const existing = findWord(data.word);
  if (existing) return { word: existing, added: false };
  const w = {
    id: newId(),
    word: data.word.trim(),
    meaning: data.meaning || '',
    example: data.example || '',
    use: data.use || '',
    phonetic: data.phonetic || '',
    say: data.say || '',
    audio: data.audio || '',
    myLine: data.myLine || '',
    source: data.source || '',
    added: today(),
    stage: 0,
    due: addDays(1),
  };
  state.words.unshift(w);
  save();
  return { word: w, added: true };
}

async function lookup(word) {
  const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.trim())}`);
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data) || !data.length) return null;
  const entry = data[0];
  let meaning = '';
  let example = '';
  for (const m of entry.meanings || []) {
    for (const d of m.definitions || []) {
      if (!meaning) meaning = `(${m.partOfSpeech}) ${d.definition}`;
      if (!example && d.example) example = d.example;
    }
  }
  const phon = (entry.phonetics || []).find((p) => p.text) || {};
  const aud = (entry.phonetics || []).find((p) => p.audio) || {};
  return { meaning, example, phonetic: entry.phonetic || phon.text || '', audio: aud.audio || '' };
}

$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const word = $('f-word').value.trim();
  const msg = $('add-msg');
  if (!word) { msg.textContent = 'Type a word or phrase first.'; $('f-word').focus(); return; }
  if (findWord(word)) { msg.textContent = `"${word}" is already in your words.`; return; }

  const manualOpen = !$('manual').hidden;
  const base = { word, myLine: $('f-line').value.trim(), source: $('f-source').value.trim() };

  if (manualOpen) {
    const meaning = $('f-meaning').value.trim();
    if (!meaning) { msg.textContent = 'Type a meaning, then save.'; $('f-meaning').focus(); return; }
    addWord({ ...base, meaning, example: $('f-example').value.trim() });
    finishAdd(word);
    return;
  }

  $('add-btn').disabled = true;
  msg.textContent = 'Looking it up...';
  let found = null;
  try { found = await lookup(word); } catch (err) { found = null; }
  $('add-btn').disabled = false;

  if (found && found.meaning) {
    addWord({ ...base, ...found });
    finishAdd(word);
  } else {
    $('manual').hidden = false;
    $('add-btn').textContent = 'Save word';
    msg.textContent = `Couldn't find "${word}" in the dictionary (phrases often aren't there). Type the meaning and save.`;
    $('f-meaning').focus();
  }
});

function finishAdd(word) {
  $('add-form').reset();
  $('manual').hidden = true;
  $('add-btn').textContent = 'Look up and add';
  $('add-msg').textContent = `Added "${word}". You'll review it tomorrow.`;
  renderWords();
  updateBadge();
}

/* ---------- Today ---------- */
function dueWords() {
  const t = today();
  return state.words.filter((w) => w.due <= t);
}

function renderToday() {
  const w = wordOfTheDay();
  if (w) {
    $('wotd-word').textContent = w.word;
    $('wotd-meaning').textContent = w.meaning;
    $('wotd-use').textContent = w.use || '';
    $('wotd-example').textContent = w.example ? `"${w.example}"` : '';
    $('wotd-listen').href = youglish(w.word);
    setPron('wotd', w);
    $('wotd-example-speak').hidden = !w.example;
    const have = !!findWord(w.word);
    $('wotd-add').disabled = have;
    $('wotd-add').textContent = have ? 'In my words' : 'Add to my words';
  } else {
    $('wotd-word').textContent = 'No word list';
    $('wotd-meaning').textContent = 'words.json could not be loaded.';
  }

  const due = dueWords().length;
  $('due-summary').textContent = due === 0
    ? 'Nothing to review today.'
    : `${due} word${due === 1 ? '' : 's'} to review today.`;
  $('start-review').disabled = due === 0;

  $('stat-total').textContent = state.words.length;
  $('stat-learned').textContent = state.words.filter((x) => x.stage >= LEARNED_STAGE).length;
  const last = state.sessions.find((x) => x.perMin != null);
  $('stat-fillers').textContent = last ? last.perMin.toFixed(1) : '–';
  updateBadge();
}

$('wotd-add').addEventListener('click', () => {
  const w = wordOfTheDay();
  if (!w) return;
  const { added } = addWord({ word: w.word, meaning: w.meaning, example: w.example, use: w.use, say: w.say, source: 'Word of the day' });
  toast(added ? `Added "${w.word}".` : 'Already in your words.');
  renderToday();
});
$('start-review').addEventListener('click', () => showTab('review'));

function updateBadge() {
  const n = dueWords().length;
  const b = $('due-badge');
  b.hidden = n === 0;
  b.textContent = n;
  b.setAttribute('aria-label', `${n} due`);
}

/* ---------- Review ---------- */
let queue = [];
let current = null;
let reviewedCount = 0;

function startReview() {
  queue = dueWords().map((w) => w.id);
  reviewedCount = 0;
  nextCard();
}

function nextCard() {
  current = state.words.find((w) => w.id === queue[0]) || null;
  const done = !current;
  $('review-card').hidden = done;
  $('review-done').hidden = !done;
  $('review-progress').textContent = done ? '' : `${queue.length} left`;
  if (done) { updateBadge(); return; }

  $('rv-word').textContent = current.word;
  setPron('rv', current);
  $('rv-meaning').textContent = current.meaning;
  $('rv-example').textContent = current.example ? `"${current.example}"` : '';
  $('rv-example-speak').hidden = !current.example;
  $('rv-myline').textContent = current.myLine ? `You heard: "${current.myLine}"${current.source ? ` (${current.source})` : ''}` : '';
  $('rv-myline').hidden = !current.myLine;
  $('rv-back').hidden = true;
  $('rv-show').hidden = false;
  $('rv-again').hidden = true;
  $('rv-good').hidden = true;
  $('rv-show').focus();
}

$('rv-show').addEventListener('click', () => {
  $('rv-back').hidden = false;
  $('rv-show').hidden = true;
  $('rv-again').hidden = false;
  $('rv-good').hidden = false;
  $('rv-good').focus();
});

$('rv-good').addEventListener('click', () => {
  current.stage = Math.min(current.stage + 1, INTERVALS.length - 1);
  current.due = addDays(INTERVALS[current.stage]);
  save();
  queue.shift();
  reviewedCount++;
  nextCard();
});

$('rv-again').addEventListener('click', () => {
  current.stage = 0;
  current.due = addDays(1);
  save();
  // Show it once more at the end of this session.
  queue.push(queue.shift());
  if (queue.length === 1 && queue[0] === current.id) {
    // Only card left: it stays due tomorrow; end the session.
    queue = [];
  }
  nextCard();
});


/* ---------- Words list ---------- */
function renderWords() {
  const q = norm($('search').value || '');
  const list = $('word-list');
  list.replaceChildren();
  const words = state.words.filter((w) => !q || norm(w.word).includes(q) || norm(w.meaning).includes(q));
  $('empty-words').hidden = state.words.length > 0;
  for (const w of words) {
    const due = w.due <= today() ? 'due today' : `next review ${w.due}`;
    const detail = el('div', { className: 'detail' }, [
      el('p', { textContent: w.meaning }),
      w.example ? el('p', { className: 'example', textContent: `"${w.example}"` }) : null,
      w.myLine ? el('p', { className: 'myline', textContent: `You heard: "${w.myLine}"${w.source ? ` (${w.source})` : ''}` }) : null,
      el('p', { className: 'hint', textContent: `Added ${w.added} · ${due}` }),
    ]);
    const row = el('div', { className: 'row' });
    const hear = el('button', { type: 'button', className: 'icon', textContent: '🔊 Hear it' });
    hear.setAttribute('aria-label', `Hear it: ${w.word}`);
    hear.addEventListener('click', () => sayWord(w, 'normal', hear));
    if (isSingleWord(w.word) && !w.audio) fetchPron(w.word);
    const listen = el('a', { className: 'button', href: youglish(w.word), target: '_blank', rel: 'noopener', textContent: 'Hear it used' });
    const sounds = soundsLike(w);
    if (sounds) detail.prepend(el('p', { className: 'sounds', textContent: `Sounds like: ${sounds}` }));
    const del = el('button', { type: 'button', className: 'secondary', textContent: 'Delete' });
    del.setAttribute('aria-label', `Delete ${w.word}`);
    del.addEventListener('click', () => {
      if (!confirmDelete(w.word)) return;
      state.words = state.words.filter((x) => x.id !== w.id);
      save();
      renderWords();
      updateBadge();
    });
    row.append(hear, listen, del);
    detail.append(row);
    list.append(el('li', {}, el('details', {}, [el('summary', { textContent: w.word }), detail])));
  }
}
// Kept separate so tests can stub it.
function confirmDelete(word) { return window.confirm(`Delete "${word}"?`); }
$('search').addEventListener('input', renderWords);

/* ---------- Speak ---------- */
const TOPICS = [
  'Give your stand-up update: yesterday, today, and any blockers.',
  'Explain a defect you found this week to a developer.',
  'Tell me about yourself in one minute.',
  'Explain the difference between ABC and TAC routing to a new tester.',
  'Describe how you review AI-generated test cases.',
  'Explain why Playwright does not need hard waits.',
  'Disagree politely with a request to skip regression testing.',
  'Describe a project you are proud of and your role in it.',
  'Explain a complex topic you know well to a non-technical friend.',
  'Use three words from your list in a short story about your day.',
];
let topicIdx = Math.floor(Math.random() * TOPICS.length);
function showTopic() { $('topic').textContent = TOPICS[topicIdx]; }
$('new-topic').addEventListener('click', () => { topicIdx = (topicIdx + 1) % TOPICS.length; showTopic(); });

// Strong fillers are almost always noise. Soft fillers can be legitimate, so they're listed separately.
const STRONG = ['um', 'umm', 'uh', 'uhh', 'uhm', 'er', 'erm', 'ah', 'hmm', 'mm'];
const SOFT = ['you know', 'i mean', 'sort of', 'kind of', 'basically', 'actually', 'literally', 'like', 'so yeah', 'right'];

function analyzeText(text, seconds) {
  const words = (text.match(/[A-Za-z']+/g) || []).length;
  const counts = {};
  let marked = escapeHtml(text);
  for (const f of [...SOFT, ...STRONG]) {
    const re = new RegExp(`\\b${f.replace(/ /g, '\\s+')}\\b`, 'gi');
    const n = (text.match(re) || []).length;
    if (n) counts[f] = n;
  }
  const strong = STRONG.reduce((a, f) => a + (counts[f] || 0), 0);
  const soft = SOFT.reduce((a, f) => a + (counts[f] || 0), 0);
  const total = strong + soft;
  // Per-minute rate only makes sense for a real recording; typed text gets null.
  const minutes = seconds >= 5 ? seconds / 60 : 0;
  const perMin = minutes > 0 ? total / minutes : null;
  const all = [...SOFT, ...STRONG].map((f) => f.replace(/ /g, '\\s+')).join('|');
  marked = marked.replace(new RegExp(`\\b(${all})\\b`, 'gi'), '<mark>$1</mark>');
  return { words, counts, strong, soft, total, perMin, minutes, marked };
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let recordedSeconds = 0;

$('analyze').addEventListener('click', () => {
  const text = $('transcript').value.trim();
  if (!text) { toast('Record or type something first.'); return; }
  const r = analyzeText(text, recordedSeconds);
  $('results').hidden = false;
  $('r-words').textContent = r.words;
  $('r-fillers').textContent = r.total;
  $('r-permin').textContent = r.perMin == null ? '–' : r.perMin.toFixed(1);
  const parts = Object.entries(r.counts).map(([k, v]) => `"${k}" ×${v}`);
  $('r-breakdown').textContent = parts.length
    ? `Found: ${parts.join(', ')}. Words like "like" and "actually" are only fillers when they add nothing, so check the highlights.`
    : 'No fillers found. Nice!';
  $('r-marked').innerHTML = r.marked;
  state.sessions.unshift({ date: new Date().toISOString(), seconds: Math.round(recordedSeconds), words: r.words, fillers: r.total, perMin: r.perMin == null ? null : Number(r.perMin.toFixed(2)) });
  state.sessions = state.sessions.slice(0, 60);
  save();
  renderHistory();
});

$('copy-claude').addEventListener('click', async () => {
  const text = $('transcript').value.trim();
  if (!text) { toast('Nothing to copy yet.'); return; }
  const prompt = [
    'Please coach my spoken English. Here is a transcript of me speaking.',
    `Topic: ${TOPICS[topicIdx]}`,
    '',
    'Give me: 1) my filler words and how many, 2) two or three sentences rewritten the way a fluent native speaker would say them, 3) any grammar fixes, 4) one phrase I could use next time.',
    '',
    'Transcript:',
    text,
  ].join('\n');
  toast((await copyText(prompt)) ? 'Copied. Paste it into Claude.' : 'Copy failed. Select the text and copy it.');
});

function renderHistory() {
  const ul = $('history');
  ul.replaceChildren();
  if (!state.sessions.length) { ul.append(el('li', { textContent: 'No practice yet.' })); return; }
  for (const s of state.sessions.slice(0, 10)) {
    const d = new Date(s.date);
    const rate = s.perMin == null ? '' : ` · ${s.perMin.toFixed(1)}/min`;
    ul.append(el('li', { textContent: `${d.toLocaleDateString()} · ${s.words} words · ${s.fillers} fillers${rate}` }));
  }
}

/* Recording: MediaRecorder for playback, Web Speech API for live transcript when available. */
let mediaRecorder = null;
let recognition = null;
let chunks = [];
let recStart = 0;
let timerInt = null;
let baseText = '';

function fmt(sec) { return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`; }

$('rec-btn').addEventListener('click', async () => {
  if (mediaRecorder && mediaRecorder.state === 'recording') { stopRecording(); return; }
  if (!navigator.mediaDevices || !window.MediaRecorder) {
    toast('Recording is not supported here. Use the keyboard mic in the transcript box.');
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    toast('Microphone permission was denied.');
    return;
  }
  chunks = [];
  mediaRecorder = new MediaRecorder(stream);
  mediaRecorder.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
  mediaRecorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks, { type: mediaRecorder.mimeType || 'audio/mp4' });
    const a = $('playback');
    if (a.src) URL.revokeObjectURL(a.src);
    a.src = URL.createObjectURL(blob);
    a.hidden = false;
  };
  mediaRecorder.start();
  recStart = Date.now();
  recordedSeconds = 0;
  $('rec-btn').textContent = 'Stop recording';
  $('rec-timer').textContent = '0:00';
  timerInt = setInterval(() => {
    const s = (Date.now() - recStart) / 1000;
    $('rec-timer').textContent = fmt(s);
    if (s >= 120) stopRecording(); // safety cap: 2 minutes
  }, 250);
  startRecognition();
});

function stopRecording() {
  if (mediaRecorder && mediaRecorder.state === 'recording') mediaRecorder.stop();
  recordedSeconds = (Date.now() - recStart) / 1000;
  clearInterval(timerInt);
  $('rec-btn').textContent = 'Start recording';
  if (recognition) { try { recognition.stop(); } catch (e) { /* already stopped */ } recognition = null; }
}

function startRecognition() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return; // the keyboard mic fallback still works
  baseText = $('transcript').value ? `${$('transcript').value.trim()} ` : '';
  recognition = new SR();
  recognition.lang = 'en-US';
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.onresult = (ev) => {
    let finalText = '';
    let interim = '';
    for (let i = 0; i < ev.results.length; i++) {
      const r = ev.results[i];
      if (r.isFinal) finalText += r[0].transcript + ' ';
      else interim += r[0].transcript;
    }
    $('transcript').value = (baseText + finalText + interim).trim();
  };
  recognition.onerror = () => { /* fall back to keyboard dictation silently */ };
  try { recognition.start(); } catch (e) { recognition = null; }
}

/* ---------- Push notifications ---------- */
function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}
function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }

async function renderPushStatus() {
  const s = $('push-status');
  if (!pushSupported()) {
    s.textContent = isStandalone()
      ? 'Notifications are not supported on this device.'
      : 'On iPhone, first add this app to your Home Screen (Share → Add to Home Screen), then open it from there.';
    $('push-enable').disabled = true;
    return;
  }
  $('push-enable').disabled = false;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (sub) {
    s.textContent = 'Notifications are on for this phone.';
    showSubscription(sub);
  } else if (Notification.permission === 'denied') {
    s.textContent = 'Notifications are blocked. Turn them on in iPhone Settings → Notifications → Word Coach.';
  } else {
    s.textContent = 'Notifications are off.';
  }
}

function showSubscription(sub) {
  $('sub-box').hidden = false;
  $('sub-json').value = JSON.stringify(sub);
}

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

$('push-enable').addEventListener('click', async () => {
  const key = (window.APP_CONFIG || {}).vapidPublicKey || '';
  if (!key || key.startsWith('PASTE')) {
    toast('Add your VAPID public key to config.js first (see README).');
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('Notifications were not allowed.'); renderPushStatus(); return; }
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
    showSubscription(sub);
    toast('Subscribed. Copy the subscription into GitHub.');
    renderPushStatus();
  } catch (e) {
    toast('Could not subscribe. Check the VAPID key in config.js.');
  }
});

$('push-test').addEventListener('click', async () => {
  if (!('Notification' in window) || Notification.permission !== 'granted') { toast('Enable notifications first.'); return; }
  const reg = await navigator.serviceWorker.ready;
  const w = wordOfTheDay();
  reg.showNotification(w ? `Word of the day: ${w.word}` : 'Word Coach', { body: w ? w.meaning : 'Time to practise.', icon: './icons/icon-192.png' });
});

$('copy-sub').addEventListener('click', async () => {
  toast((await copyText($('sub-json').value)) ? 'Copied.' : 'Copy failed. Select the text and copy it.');
});

/* ---------- Backup ---------- */
$('export').addEventListener('click', async () => {
  const data = JSON.stringify({ app: 'word-coach', version: 1, exported: new Date().toISOString(), ...state }, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const file = new File([blob], `word-coach-backup-${today()}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Word Coach backup' }); return; } catch (e) { /* user cancelled */ return; }
  }
  const a = el('a', { href: URL.createObjectURL(blob), download: file.name });
  document.body.append(a);
  a.click();
  a.remove();
});

$('import').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.words)) throw new Error('bad file');
    let added = 0;
    for (const w of data.words) {
      if (w && w.word && !findWord(w.word)) { state.words.push(w); added++; }
    }
    if (Array.isArray(data.sessions) && !state.sessions.length) state.sessions = data.sessions;
    save();
    toast(`Imported ${added} new word${added === 1 ? '' : 's'}.`);
    renderToday();
  } catch (err) {
    toast('That file is not a Word Coach backup.');
  }
  e.target.value = '';
});

/* ---------- Pronunciation ---------- */
// Text-to-speech uses the phone's built-in voices (free, works offline on iPhone).

// iPhone Safari drops speech if cancel() and speak() run back to back, so only cancel when something is playing.
function speak(text, speed, btn) {
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    toast('This device cannot read words aloud.');
    return;
  }
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
  if (speechSynthesis.paused && speechSynthesis.resume) speechSynthesis.resume();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US'; // no explicit voice: a chosen voice that isn't downloaded makes iPhone silent
  u.rate = speed === 'slow' ? 0.55 : 0.9;
  let started = false;
  if (btn) btn.classList.add('listening');
  const done = () => { if (btn) btn.classList.remove('listening'); };
  u.onstart = () => { started = true; };
  u.onend = done;
  u.onerror = () => { done(); toast('Could not play the voice. Check the volume and that the phone is not on silent.'); };
  speechSynthesis.speak(u);
  // If nothing started after 2 seconds, tell the person instead of failing silently.
  setTimeout(() => {
    if (!started) {
      done();
      try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
      toast('No sound from the phone voice. Turn off silent mode and turn the volume up, then tap again.');
    }
  }, 2000);
}

// "Sounds like" uses the easy respelling when we have one, otherwise the dictionary's phonetic symbols.
function soundsLike(w) { return w.say || w.phonetic || ''; }

const phonCache = (() => { try { return JSON.parse(localStorage.getItem('wordcoach.phon') || '{}'); } catch (e) { return {}; } })();
// Looks up the dictionary's phonetic spelling and recorded audio (MP3) for a single word, cached on the phone.
async function fetchPron(word) {
  const key = norm(word);
  const hit = phonCache[key];
  if (hit && typeof hit === 'object') return hit;
  let entry = { phonetic: '', audio: '' };
  try {
    const r = await lookup(word);
    if (r) entry = { phonetic: r.phonetic || '', audio: r.audio || '' };
  } catch (e) { return entry; } // offline: don't cache, try again next time
  phonCache[key] = entry;
  try { localStorage.setItem('wordcoach.phon', JSON.stringify(phonCache)); } catch (e) { /* ignore */ }
  return entry;
}
function isSingleWord(word) { return !/\s/.test(word.trim()); }

// Plays the recorded pronunciation when there is one (works even when the phone voice is silent),
// otherwise falls back to the phone's text-to-speech.
let player = null;
async function sayWord(w, speed, btn) {
  if (!w) return;
  let url = w.audio || '';
  const cached = phonCache[norm(w.word)];
  if (!url && cached && typeof cached === 'object') url = cached.audio;
  if (url) {
    try {
      if (player) player.pause();
      player = new Audio(url);
      player.playbackRate = speed === 'slow' ? 0.6 : 1;
      if ('preservesPitch' in player) player.preservesPitch = true;
      if (btn) btn.classList.add('listening');
      player.onended = () => btn && btn.classList.remove('listening');
      await player.play();
      return;
    } catch (e) {
      if (btn) btn.classList.remove('listening');
      // fall through to text-to-speech
    }
  }
  speak(w.word, speed, btn);
}

const pronTarget = {};
function setPron(prefix, w) {
  pronTarget[prefix] = w;
  const box = $(`${prefix}-sounds`);
  const show = (text) => {
    box.replaceChildren();
    if (text) box.append('Sounds like: ', el('b', { textContent: text }));
  };
  show(soundsLike(w));
  if (isSingleWord(w.word)) {
    fetchPron(w.word).then((r) => {
      if (pronTarget[prefix] === w && !w.say && !w.phonetic && r.phonetic) show(r.phonetic);
    });
  }
  const res = $(`${prefix}-result`);
  res.textContent = '';
  res.className = 'say-result';
  $(`${prefix}-fallback`).hidden = true;
  $(`${prefix}-typed`).value = '';
}

function simplify(t) { return norm(t).replace(/[^a-z0-9' ]/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim(); }
function matches(heard, target) {
  const h = simplify(heard);
  const t = simplify(target.replace(/-/g, ' '));
  return h === t || (` ${h} `).includes(` ${t} `) || h.replace(/ /g, '') === t.replace(/ /g, '');
}

function showResult(prefix, heardList) {
  const w = pronTarget[prefix];
  const res = $(`${prefix}-result`);
  const heard = heardList.find((h) => h && h.trim()) || '';
  if (!heard) {
    res.className = 'say-result try';
    res.textContent = "I didn't catch anything. Tap Say it and speak a little louder.";
  } else if (heardList.some((h) => matches(h, w.word))) {
    res.className = 'say-result good';
    res.textContent = `✓ Nice! I heard "${heard}".`;
  } else {
    res.className = 'say-result try';
    res.textContent = `I heard "${heard}". Tap 🐢 Slowly, listen, then try again.`;
  }
}

let activeRec = null;
function startSayIt(prefix) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $(`${prefix}-say`);
  if (!SR) { $(`${prefix}-fallback`).hidden = false; $(`${prefix}-typed`).focus(); return; }
  if (activeRec) { try { activeRec.abort(); } catch (e) { /* ignore */ } }
  if ('speechSynthesis' in window && speechSynthesis.speaking) speechSynthesis.cancel();
  let rec;
  try { rec = new SR(); } catch (e) { $(`${prefix}-fallback`).hidden = false; return; }
  activeRec = rec;
  rec.lang = 'en-US';
  rec.interimResults = false;
  rec.continuous = false;
  rec.maxAlternatives = 5;
  let got = false;
  btn.classList.add('listening');
  $(`${prefix}-result`).className = 'say-result';
  $(`${prefix}-result`).textContent = 'Listening... say the word now.';
  rec.onresult = (ev) => {
    got = true;
    const alts = [];
    for (let i = 0; i < ev.results[0].length; i++) alts.push(ev.results[0][i].transcript);
    showResult(prefix, alts);
  };
  const useKeyboard = (msg) => {
    $(`${prefix}-fallback`).hidden = false;
    $(`${prefix}-result`).className = 'say-result try';
    $(`${prefix}-result`).textContent = msg;
  };
  rec.onerror = (ev) => {
    if (ev.error === 'no-speech') return; // handled in onend
    useKeyboard(ev.error === 'not-allowed' || ev.error === 'service-not-allowed'
      ? 'Microphone or Speech Recognition is not allowed. Use the keyboard mic below instead.'
      : 'Live listening is not working here. Use the keyboard mic below instead.');
  };
  // Some iPhones never answer from a home-screen app; don't leave the button stuck on "Listening".
  const timer = setTimeout(() => {
    if (!got) { try { rec.abort(); } catch (e) { /* ignore */ } useKeyboard('Live listening is not working here. Use the keyboard mic below instead.'); }
  }, 8000);
  rec.onend = () => {
    clearTimeout(timer);
    btn.classList.remove('listening');
    if (activeRec === rec) activeRec = null;
    if (!got && $(`${prefix}-result`).textContent.startsWith('Listening')) showResult(prefix, []);
  };
  try { rec.start(); } catch (e) { btn.classList.remove('listening'); $(`${prefix}-fallback`).hidden = false; }
}

for (const prefix of ['wotd', 'rv']) {
  $(`${prefix}-speak`).addEventListener('click', (e) => sayWord(pronTarget[prefix], 'normal', e.currentTarget));
  $(`${prefix}-slow`).addEventListener('click', (e) => sayWord(pronTarget[prefix], 'slow', e.currentTarget));
  $(`${prefix}-say`).addEventListener('click', () => pronTarget[prefix] && startSayIt(prefix));
  $(`${prefix}-check`).addEventListener('click', () => showResult(prefix, [$(`${prefix}-typed`).value]));
  $(`${prefix}-typed`).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); showResult(prefix, [$(`${prefix}-typed`).value]); } });
  $(`${prefix}-example-speak`).addEventListener('click', () => {
    const w = pronTarget[prefix];
    if (w && w.example) speak(w.example, 'normal', $(`${prefix}-example-speak`));
  });
}

/* ---------- Start ---------- */
window.addEventListener('error', (e) => toast(`Something went wrong: ${e.message}`));
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

(async function init() {
  await loadBuiltin();
  showTopic();
  showTab((location.hash || '#today').slice(1));
})();
