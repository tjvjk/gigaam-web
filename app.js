// Public page: record or pick a file -> text. The model loads on first use.
// The worker (transcribe-web.js) and its messages are described in
// ../app/worker-main.js; ../app is the developer UI with all the switches.
'use strict';
const MODEL = 'https://huggingface.co/handy-computer/gigaam-multilingual-v2-e2e-rnnt-gguf/resolve/main/gigaam-multilingual-v2-e2e-rnnt-Q4_K_M.gguf';
const SR = 16000;
// '' sends no language, which selects the model's own auto mode.
const LANGS = {
  '': 'Auto-detect',
  hy: 'Armenian · Հայերեն', az: 'Azerbaijani · Azərbaycanca', ba: 'Bashkir · Башҡортса', be: 'Belarusian · Беларуская',
  nl: 'Dutch · Nederlands', en: 'English', fr: 'French · Français', ka: 'Georgian · ქართული', de: 'German · Deutsch',
  it: 'Italian · Italiano', kk: 'Kazakh · Қазақша', ky: 'Kyrgyz · Кыргызча', pl: 'Polish · Polski', pt: 'Portuguese · Português',
  ro: 'Romanian · Română', ru: 'Russian · Русский', es: 'Spanish · Español', tg: 'Tajik · Тоҷикӣ', tt: 'Tatar · Татарча',
  tk: 'Turkmen · Türkmençe', uz: 'Uzbek · Oʻzbekcha',
};
const $ = (id) => document.getElementById(id);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

let worker = null, loaded = false, backend = navigator.gpu ? 'auto' : 'cpu', phase = '';
let job = 0;            // bumped by every start and cancel, so stale results are ignored
let pcm = null, name = '', usedLang = '';
let recorder = null;

// ---- screens ---------------------------------------------------------------
function show(screen) {
  $('start').hidden = screen !== 'start';
  $('work').hidden = screen !== 'work';
  $('done').hidden = screen !== 'done';
  $('text').hidden = screen === 'start' || !$('text').textContent;
  $('lang').disabled = screen === 'work';
}
function message(text) { $('msg').textContent = text; $('msg').hidden = !text; }
function working(label, value) {
  $('workLabel').textContent = label;
  if (value === undefined) $('bar').removeAttribute('value'); else $('bar').value = value;
}
function fail(text) { stopWorker(); $('text').textContent = ''; show('start'); message(text); }

// ---- language ----------------------------------------------------------------
for (const [code, label] of Object.entries(LANGS)) $('lang').append(new Option(label, code));
const names = Object.values(LANGS).slice(1).map((l) => l.split(' · ')[0]);
$('langs').textContent = `Works with ${names.length} languages: ${names.join(', ')}.`;
$('lang').value = LANGS[localStorage.getItem('lang')] ? localStorage.getItem('lang') : '';
$('lang').onchange = () => {
  localStorage.setItem('lang', $('lang').value);
  $('redo').hidden = $('lang').value === usedLang;
  $('redo').textContent = $('lang').value ? `Redo in ${LANGS[$('lang').value].split(' · ')[0]}` : 'Redo with auto-detect';
};

// ---- worker ------------------------------------------------------------------
function stopWorker() { job++; worker?.terminate(); worker = null; loaded = false; }

function transcribe() {
  usedLang = $('lang').value;
  $('redo').hidden = true;
  $('text').textContent = ''; $('text').lang = usedLang;
  message(''); show('work'); job++;
  if (loaded) return run();
  working('Getting ready…');
  phase = 'init';
  worker = new Worker('transcribe-web.js');
  worker.onmessage = onMessage;
  worker.onerror = (e) => onError(e.message);
  worker.postMessage({ type: 'load', modelUrl: MODEL, backend, threads: Math.min(8, navigator.hardwareConcurrency || 4) });
}

function run() {
  phase = 'run';
  working('Writing it down…');
  const copy = pcm.slice(); // keep the audio for "Redo"
  // Cutting costs some accuracy, so only long audio is cut to show progress.
  worker.postMessage({ type: 'run', id: job, pcm: copy, language: usedLang, split: pcm.length > 600 * SR }, [copy.buffer]);
}

function onMessage({ data: m }) {
  if (m.type === 'log') console.log(m.text);
  else if (m.type === 'progress' && m.phase === 'download') {
    phase = 'download';
    const mb = (b) => Math.round(b / 1e6);
    working(m.total ? `Downloading the speech model, one time only: ${mb(m.loaded)} of ${mb(m.total)} MB` : 'Downloading the speech model…', m.total ? m.loaded / m.total : undefined);
  } else if (m.type === 'progress') { phase = 'init'; working('Getting ready…'); }
  else if (m.type === 'loaded') { loaded = true; $('note').hidden = true; run(); }
  else if (m.type === 'error') onError(m.message);
  else if (m.id !== job) return;
  else if (m.type === 'segment') {
    if (m.text) $('text').textContent += ($('text').textContent ? '\n\n' : '') + m.text;
    show('work');
    working('Writing it down…', (m.index + 1) / m.count);
  } else if (m.type === 'done') {
    if ($('text').textContent) show('done');
    else { show('start'); message('No speech found. Try again, or choose the language yourself.'); }
  }
}

function onError(detail) {
  console.error(phase, detail);
  if (phase !== 'download' && backend === 'auto') { // graphics card trouble: use the processor
    stopWorker(); backend = 'cpu'; return transcribe();
  }
  fail(phase === 'download'
    ? 'The download did not finish. Check your connection and that you have 500 MB of free space, then try again.'
    : 'Something went wrong. Reload the page and try again.');
}

// ---- audio ---------------------------------------------------------------------
async function useAudio(blob, fileName) {
  const mine = ++job;
  message(''); $('text').textContent = ''; show('work'); working('Opening the audio…');
  try {
    // A 16 kHz context resamples while decoding; channels are averaged to mono.
    const buf = await new OfflineAudioContext(1, 1, SR).decodeAudioData(await blob.arrayBuffer());
    if (mine !== job) return;
    const out = new Float32Array(buf.length), n = buf.numberOfChannels;
    for (let c = 0; c < n; c++) { const d = buf.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] += d[i] / n; }
    pcm = out; name = fileName;
  } catch (e) {
    console.error(e);
    if (mine === job) { show('start'); message('This file could not be opened. Try an MP3, M4A, WAV or MP4 file.'); }
    return;
  }
  transcribe();
}

// Hold to record, release to finish. A quick tap (or the keyboard) starts
// hands-free recording instead, and the next tap finishes it.
let held = false, starting = false, pressedAt = 0;
$('rec').onpointerdown = (e) => {
  if (e.button !== 0) return;
  if (recorder) return recorder.stop();
  held = true; pressedAt = Date.now();
  $('rec').setPointerCapture(e.pointerId);
  record();
};
$('rec').onpointerup = $('rec').onpointercancel = () => {
  if (!held) return;
  held = false;
  if (recorder && Date.now() - pressedAt > 400) recorder.stop();
};
$('rec').onclick = (e) => { if (e.detail === 0) { if (recorder) recorder.stop(); else record(); } }; // keyboard
$('rec').oncontextmenu = (e) => e.preventDefault(); // long press on touch screens

async function record() {
  if (starting) return; // the permission prompt is still open
  starting = true;
  message('');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) { console.error(e); return message('Please allow the microphone in your browser, then try again.'); }
  finally { starting = false; }
  const chunks = [], t0 = Date.now();
  const tick = () => { $('recLabel').textContent = `${clock((Date.now() - t0) / 1000)} · ${held ? 'Release' : 'Tap'} to finish`; };
  const timer = setInterval(tick, 200);
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => {
    clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
    const type = recorder.mimeType; recorder = null;
    document.body.classList.remove('recording');
    $('recLabel').textContent = 'Hold to record'; $('pick').hidden = false;
    useAudio(new Blob(chunks, { type }), 'recording');
  };
  recorder.start(1000);
  document.body.classList.add('recording'); $('pick').hidden = true; tick();
}
$('pick').onclick = () => $('file').click();
$('file').onchange = () => { const f = $('file').files[0]; $('file').value = ''; if (f) useAudio(f, f.name); };

const canDrop = () => !recorder && $('work').hidden && !$('pick').disabled;
document.ondragover = (e) => { e.preventDefault(); document.body.classList.toggle('over', canDrop()); };
document.ondragleave = (e) => { if (!e.relatedTarget) document.body.classList.remove('over'); };
document.ondrop = (e) => {
  e.preventDefault(); document.body.classList.remove('over');
  const f = e.dataTransfer.files[0];
  if (f && canDrop()) useAudio(f, f.name);
};

// ---- buttons -------------------------------------------------------------------
$('cancel').onclick = () => { stopWorker(); $('text').textContent = ''; show('start'); };
$('again').onclick = () => { pcm = null; $('text').textContent = ''; message(''); show('start'); };
$('redo').onclick = transcribe;
$('copy').onclick = async () => {
  await navigator.clipboard.writeText($('text').textContent);
  $('copy').textContent = 'Copied'; setTimeout(() => { $('copy').textContent = 'Copy text'; }, 1500);
};
$('save').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([$('text').textContent + '\n'], { type: 'text/plain' }));
  a.download = name.replace(/\.[^.]+$/, '') + '.txt';
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

// ---- startup -------------------------------------------------------------------
function unsupported(text) { $('rec').disabled = $('pick').disabled = true; message(text); }
if (!('Suspending' in WebAssembly)) unsupported('This browser is not supported yet. Please open this page in Chrome or Edge on a computer.');
// coi-serviceworker.js reloads the page once to turn isolation on, so wait before complaining.
else if (!self.crossOriginIsolated) setTimeout(() => unsupported('Please reload the page. If this keeps showing, leave private browsing mode.'), 4000);
navigator.storage?.getDirectory?.()
  .then((d) => d.getFileHandle(MODEL.split('/').pop()))
  .catch(() => { $('note').hidden = false; });
