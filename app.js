// Page side: UI, audio decoding (16 kHz mono via Web Audio), and messaging to
// the worker in transcribe-web.js, which owns the wasm module and the model.
'use strict';
const $ = (id) => document.getElementById(id);
const SR = 16000;
const fmtTime = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const mib = (b) => (b / 2 ** 20).toFixed(0) + ' MiB';

const state = { loaded: false, running: false, pcm: null, name: '', runId: 0, segments: [] };
const logEl = $('log');
function log(s, cls) {
  const line = document.createElement('div');
  line.textContent = s; if (cls) line.className = cls;
  logEl.append(line); logEl.scrollTop = logEl.scrollHeight;
  if (cls === 'err') console.error(s); else console.log(s);
}
const status = (s, cls) => { $('status').textContent = s; $('status').className = cls || ''; };

// ---- environment -----------------------------------------------------------
const cores = navigator.hardwareConcurrency || 4;
for (const n of [1, 2, 4, 6, 8]) {
  const o = new Option(String(n), n); $('threads').append(o);
}
// PTHREAD_POOL_SIZE is 8: never ask for more workers than the pool holds.
$('threads').value = String([8, 6, 4, 2, 1].find((n) => n <= cores));
const envBadges = [
  ['isolated', self.crossOriginIsolated],
  ['WebGPU', !!navigator.gpu],
  [`${cores} cores`, true],
];
$('env').innerHTML = envBadges.map(([t, ok]) => `<span class="badge ${ok ? 'ok' : 'bad'}">${t}</span>`).join(' ');
if (!self.crossOriginIsolated) log('Page is not cross-origin isolated: threads will not work. Reload the page; private windows may block the service worker.', 'err');
if (!navigator.gpu) $('backend').value = 'cpu';

// ---- worker ----------------------------------------------------------------
const worker = new Worker('transcribe-web.js');
worker.onerror = (e) => { log('worker error: ' + (e.message || e), 'err'); status('Worker failed to start; see log.', 'err'); };
worker.onmessage = (ev) => {
  const m = ev.data;
  switch (m.type) {
    case 'hello': worker.postMessage({ type: 'cache-info' }); break;
    case 'log': log(m.text); break;
    case 'cache': {
      const gguf = m.files.filter((f) => !f.name.endsWith('.part'));
      const total = m.files.reduce((a, f) => a + f.size, 0);
      $('cache').textContent = gguf.length ? `cache: ${gguf.map((f) => f.name.replace(/^gigaam-multilingual-v2-e2e-rnnt-/, '')).join(', ')} · ${mib(total)}` : 'cache: empty';
      break;
    }
    case 'progress': {
      const p = $('prog'); p.hidden = false;
      if (m.phase === 'download') {
        p.max = m.total || 1; p.value = m.loaded;
        status(`Downloading model… ${mib(m.loaded)}${m.total ? ' of ' + mib(m.total) : ''}`);
      } else { p.removeAttribute('value'); status('Loading weights and initializing backend…'); }
      break;
    }
    case 'loaded': onLoaded(m); break;
    case 'segment': onSegment(m); break;
    case 'done': onDone(m); break;
    case 'error': onError(m); break;
  }
};

// ---- model -----------------------------------------------------------------
$('load').onclick = () => {
  $('load').disabled = true; state.loaded = false; updateButtons();
  status('Starting…');
  worker.postMessage({ type: 'load', modelUrl: $('src').value, backend: $('backend').value, threads: Number($('threads').value) });
};
$('clear').onclick = () => worker.postMessage({ type: 'cache-clear' });

function onLoaded(m) {
  state.loaded = true;
  $('prog').hidden = true; $('load').disabled = false; $('load').textContent = 'Reload model';
  const langSel = $('lang'), keep = langSel.value || 'hy';
  langSel.length = 1;
  for (const code of m.info.languages || []) langSel.append(new Option(code, code));
  if ([...langSel.options].some((o) => o.value === keep)) langSel.value = keep;
  status(`Ready · ${m.info.variant} · backend ${m.info.backend} · ${m.cached ? 'from cache' : 'downloaded'} · ${(m.loadMs / 1000).toFixed(1)} s`, 'ok');
  log(`loaded: ${JSON.stringify(m.info)} lib load ${m.libLoadMs.toFixed(0)} ms`);
  worker.postMessage({ type: 'cache-info' });
  updateButtons();
}

function onError(m) {
  log(`${m.op || 'error'}: ${m.message}`, 'err');
  if (m.op === 'load') {
    $('prog').hidden = true; $('load').disabled = false;
    status('Load failed: ' + m.message + (($('backend').value === 'auto') ? ' — try the CPU backend.' : ''), 'err');
  } else if (m.op === 'run') {
    finishRun(); status('Transcription failed: ' + m.message, 'err');
  } else status(m.message, 'err');
}

// ---- audio input -------------------------------------------------------------
async function decodeToPcm(arrayBuffer) {
  // decodeAudioData resamples to the context rate, so a 16 kHz context gives
  // the model's input rate directly; channels are averaged to mono.
  const ctx = new OfflineAudioContext(1, 1, SR);
  const buf = await ctx.decodeAudioData(arrayBuffer);
  const n = buf.length, ch = buf.numberOfChannels, out = new Float32Array(n);
  for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i]; }
  if (ch > 1) for (let i = 0; i < n; i++) out[i] /= ch;
  return out;
}

async function setAudio(blob, name) {
  status('Decoding audio…');
  try {
    const pcm = await decodeToPcm(await blob.arrayBuffer());
    state.pcm = pcm; state.name = name;
    // Whole-file runs are the most accurate (3 min Armenian clip: 186 of 211
    // reference words vs 176 when cut every 1-2 min); cut only long audio.
    $('split').checked = pcm.length / SR > 600;
    const p = $('player'); if (p.src) URL.revokeObjectURL(p.src);
    p.src = URL.createObjectURL(blob); p.hidden = false;
    $('audioInfo').hidden = false; $('audioInfo').textContent = `${name} · ${fmtTime(pcm.length / SR)}`;
    status(state.loaded ? 'Ready.' : 'Audio ready. Load the model next.');
  } catch (e) {
    status('Could not decode audio: ' + e.message, 'err');
  }
  updateButtons();
}

$('file').onchange = () => { const f = $('file').files[0]; if (f) setAudio(f, f.name); };
const drop = $('drop');
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) setAudio(f, f.name); };

let rec = null, recTimer = 0;
$('rec').onclick = async () => {
  if (rec) { rec.stop(); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); }
  catch (e) { return status('Microphone unavailable: ' + e.message, 'err'); }
  const chunks = [];
  rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    clearInterval(recTimer); $('rec').classList.remove('on'); $('rec').textContent = '● Record';
    const blob = new Blob(chunks, { type: rec.mimeType }); rec = null;
    setAudio(blob, 'recording').then(() => { if (state.loaded) $('go').click(); });
  };
  rec.start(1000);
  const t0 = Date.now();
  $('rec').classList.add('on'); $('rec').textContent = '■ Stop recording';
  $('recTime').hidden = false; $('recTime').textContent = '0:00';
  recTimer = setInterval(() => { $('recTime').textContent = fmtTime((Date.now() - t0) / 1000); }, 500);
};

// ---- transcription ---------------------------------------------------------------
function updateButtons() {
  $('go').disabled = !(state.loaded && state.pcm && !state.running);
  $('stop').disabled = !(state.running && state.split); // stops between pieces only
  const hasText = state.segments.some((s) => s && s.text);
  $('copy').disabled = $('save').disabled = !hasText;
  $('load').disabled = state.running;
}

$('go').onclick = () => {
  state.running = true; state.segments = [];
  $('segments').textContent = ''; $('stats').textContent = '';
  const rp = $('runProg'); rp.hidden = false; rp.max = 1;
  state.split = $('split').checked;
  if (state.split) rp.value = 0; else rp.removeAttribute('value'); // one piece: no progress to show
  status('Transcribing…');
  const id = ++state.runId;
  // Copy so the decoded audio stays usable for another run; the copy is transferred.
  const pcm = state.pcm.slice();
  worker.postMessage({ type: 'run', id, pcm, language: $('lang').value, split: $('split').checked, ...(window.__splitOpts || {}) }, [pcm.buffer]);
  updateButtons();
};
$('stop').onclick = () => { worker.postMessage({ type: 'cancel' }); status('Stopping after the current piece…'); };

function onSegment(m) {
  if (m.id !== state.runId) return;
  state.segments[m.index] = m;
  const row = document.createElement('div'); row.className = 'seg';
  row.innerHTML = '<span class="ts"></span><span></span>';
  row.children[0].textContent = fmtTime(m.start);
  row.children[1].textContent = m.text || '…';
  $('segments').append(row);
  $('segments').scrollTop = $('segments').scrollHeight;
  $('runProg').max = m.count; $('runProg').value = m.index + 1;
  status(`Transcribing… ${fmtTime(m.end)} of ${fmtTime(state.pcm.length / SR)}`);
  updateButtons();
}

function onDone(m) {
  if (m.id !== state.runId) return;
  finishRun();
  const rtf = m.audioSec / (m.wallMs / 1000);
  status(m.cancelled ? 'Stopped.' : 'Done.', 'ok');
  $('stats').textContent = `audio ${m.audioSec.toFixed(1)} s · wall ${(m.wallMs / 1000).toFixed(2)} s · ${rtf.toFixed(1)}× realtime · ` +
    `encode ${m.encodeMs.toFixed(0)} ms · decode ${m.decodeMs.toFixed(0)} ms · ${state.segments.filter(Boolean).length} piece(s)`;
  log($('stats').textContent);
  log('text: ' + m.text);
  window.__last = m; // for automated checks
}

function finishRun() { state.running = false; $('runProg').hidden = true; updateButtons(); }

const fullText = () => state.segments.filter((s) => s && s.text).map((s) => s.text).join('\n');
$('copy').onclick = () => navigator.clipboard.writeText(fullText()).then(() => status('Copied.', 'ok'));
$('save').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([fullText() + '\n'], { type: 'text/plain' }));
  a.download = (state.name.replace(/\.[^.]+$/, '') || 'transcript') + '.txt';
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
