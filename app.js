import { cleanTrack, mergePlaylists, parseBackup, sameTrack, toCSV } from './lib.js';
import { previewUrl, recognize, record, search } from './find.js';
import { appleTarget, finishLogin, preloadApple, preloadGoogle, redirectUri, spotifyTarget, tidalTarget, youtubeTarget } from './transfer.js';
import { CONFIG } from './config.js';

const $ = id => document.getElementById(id);
const h = (tag, props = {}, ...kids) => {
  const el = Object.assign(document.createElement(tag), props);
  for (const k in props) if (k.startsWith('aria-')) el.setAttribute(k, props[k]);
  el.append(...kids.filter(k => k != null && k !== false));
  return el;
};

/* ---------- 저장 ---------- */
const DATA = 'music-app.data', SETTINGS = 'music-app.settings';
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const load = () => JSON.parse(localStorage[DATA] || 'null') || { playlists: [{ id: newId(), name: '내 플레이리스트', tracks: [] }], recent: [], autoAdd: false };
let data = load();
let own = JSON.parse(localStorage[SETTINGS] || '{}'); // 이 기기에서 직접 넣은 값
let settings; // 직접 넣은 값이 있으면 그것을, 없으면 앱에 들어 있는 값을 쓴다
const readSettings = () => settings = { ...CONFIG, ...Object.fromEntries(Object.entries(own).filter(([, v]) => v)) };
readSettings();
const save = () => {
  try { localStorage[DATA] = JSON.stringify(data); }
  catch { toast('저장 공간이 부족해서 저장하지 못했어요.'); }
};
const listById = id => data.playlists.find(p => p.id === id);
const target = () => listById(data.target) || data.playlists[0];
let open = data.playlists[0].id;
let results = data.recent, resultsTitle = '최근에 찾은 노래';
// 다른 탭에서 바꾼 내용을 덮어쓰지 않도록 따라간다
addEventListener('storage', e => { if (e.key === DATA) { data = load(); draw(); } });

/* ---------- 알림, 이름 입력 ---------- */
let toastTimer;
function toast(text, undo) {
  clearTimeout(toastTimer);
  $('toast').replaceChildren(text, undo ? h('button', { textContent: '되돌리기', onclick: () => { undo(); save(); draw(); $('toast').hidden = true; } }) : '');
  $('toast').hidden = false;
  toastTimer = setTimeout(() => $('toast').hidden = true, 5000);
}
function ask(label, ok, value = '') {
  $('askLabel').textContent = label; $('askOk').textContent = ok; $('askInput').value = value;
  $('ask').returnValue = ''; $('ask').showModal(); $('askInput').select();
  return new Promise(done => $('ask').onclose = () => done($('ask').returnValue === 'ok' ? $('askInput').value.trim() : ''));
}

/* ---------- 미리듣기 ---------- */
const player = $('player');
let playing = null;
async function play(t) {
  if (playing === t) { player.pause(); playing = null; return draw(); }
  playing = t; draw();
  try {
    const url = await previewUrl(t);
    if (playing !== t) return;
    player.src = url;
    await player.play();
  } catch (e) {
    if (e.name === 'AbortError' || playing !== t) return;
    playing = null; draw(); toast('미리듣기를 재생할 수 없어요.');
  }
}
player.onended = () => { playing = null; draw(); };

/* ---------- 플레이리스트 ---------- */
function add(t, p = target()) {
  if (p.tracks.some(x => sameTrack(x, t))) return toast(`이미 '${p.name}'에 있어요.`);
  const copy = cleanTrack(t);
  p.tracks.push(copy); save(); draw();
  toast(`'${p.name}'에 담았어요.`, () => { p.tracks = p.tracks.filter(x => x !== copy); });
}
async function createList() {
  const name = await ask('새 플레이리스트 이름', '플레이리스트 만들기');
  if (!name) return null;
  const p = { id: newId(), name, tracks: [] };
  data.playlists.push(p); data.target = open = p.id; save(); draw();
  return p;
}

/* ---------- 화면 ---------- */
const icon = on => { const i = h('i'); i.innerHTML = on ? '<svg viewBox="0 0 10 10"><path d="M1 1h3v8H1zM6 1h3v8H6z"/></svg>' : '<svg viewBox="0 0 10 10"><path d="M2 0l8 5-8 5z"/></svg>'; return i; };
const youtubeLink = t => t.youtube ? 'https://music.youtube.com/watch?v=' + encodeURIComponent(t.youtube) : 'https://music.youtube.com/search?q=' + encodeURIComponent(`${t.artist} ${t.title}`);
const spotifyLink = t => t.spotify ? 'https://open.spotify.com/track/' + encodeURIComponent(t.spotify.split(':').pop()) : 'https://open.spotify.com/search/' + encodeURIComponent(`${t.artist} ${t.title}`);
const link = (textContent, href) => h('a', { textContent, href, target: '_blank', rel: 'noopener' });

function row(t, button) {
  const can = t.preview || t.deezerId;
  const art = h(can ? 'button' : 'div', { className: 'art', ...(can && { onclick: () => play(t), 'aria-label': `${t.title} ${playing === t ? '멈추기' : '미리듣기'}` }) },
    t.art && h('img', { src: t.art, alt: '', loading: 'lazy', onerror: e => e.target.remove() }), can && icon(playing === t));
  return h('li', {}, art, h('div', { className: 'info' }, h('b', { textContent: t.title, title: t.title }), h('span', { textContent: t.artist }),
    h('span', {}, link('YouTube Music', youtubeLink(t)), ' · ', link('Spotify', spotifyLink(t)))), button);
}

function draw() {
  const to = target(), p = listById(open) || data.playlists[0];
  open = p.id;
  $('target').replaceChildren(...data.playlists.map(x => new Option(x.name, x.id, false, x === to)), new Option('+ 새 플레이리스트', 'new'));
  $('autoAdd').checked = data.autoAdd;
  $('resultsTitle').textContent = results.length ? resultsTitle : '';
  $('results').replaceChildren(...results.map(t => {
    const has = to.tracks.some(x => sameTrack(x, t));
    return row(t, h('button', { textContent: has ? '담김' : '담기', disabled: has, onclick: () => add(t), 'aria-label': `${t.title} ${has ? '담김' : '담기'}` }));
  }));
  $('chips').replaceChildren(...data.playlists.map(x => h('button', { textContent: `${x.name} ${x.tracks.length}`, 'aria-pressed': String(x === p), onclick: () => { open = data.target = x.id; save(); draw(); } })));
  $('listView').replaceChildren(
    h('h2', { textContent: p.name }),
    h('div', { className: 'actions' },
      h('button', { className: 'primary', textContent: '다른 앱으로 옮기기', disabled: !p.tracks.length, onclick: () => openMove(p) }),
      h('button', { textContent: '이름 바꾸기', onclick: async () => { const n = await ask('플레이리스트 이름', '이름 바꾸기', p.name); if (n) { p.name = n; save(); draw(); } } }),
      data.playlists.length > 1 && h('button', { textContent: '삭제', onclick: () => {
        const at = data.playlists.indexOf(p); data.playlists.splice(at, 1); save(); draw();
        toast(`'${p.name}'을(를) 삭제했어요.`, () => { data.playlists.splice(at, 0, p); open = p.id; });
      } })),
    p.tracks.length ? h('ul', { className: 'tracks' }, ...p.tracks.map((t, i) => row(t, h('button', { textContent: '빼기', 'aria-label': `${t.title} 빼기`, onclick: () => {
      p.tracks.splice(i, 1); save(); draw(); toast(`'${t.title}'을(를) 뺐어요.`, () => p.tracks.splice(i, 0, t));
    } })))) : h('p', { className: 'empty', textContent: '아직 담은 노래가 없어요. 노래를 찾아서 담기를 눌러 보세요.' }));
  document.querySelectorAll('nav button').forEach(b => b.dataset.go === document.body.dataset.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
}

/* ---------- 듣고 찾기 ---------- */
let listening = null;
$('listen').onclick = async () => {
  if (listening) return listening.abort();
  const job = listening = new AbortController(), btn = $('listen');
  player.pause(); playing = null;
  btn.classList.add('on'); $('listenLabel').textContent = '그만 듣기'; $('listenHint').textContent = '듣고 있어요. 소리가 나는 쪽에 가까이 대 주세요';
  let hint;
  try {
    const clip = await record((level, done) => { btn.style.setProperty('--level', level.toFixed(2)); btn.style.setProperty('--done', done.toFixed(3) + 'turn'); }, job.signal);
    btn.style.setProperty('--level', 0); $('listenHint').textContent = '어떤 노래인지 찾고 있어요';
    const t = await recognize(clip, settings.auddToken, job.signal);
    if (t) {
      data.recent = [t, ...data.recent.filter(x => !sameTrack(x, t))].slice(0, 30);
      results = data.recent; resultsTitle = '최근에 찾은 노래'; save(); draw();
      hint = `찾았어요: ${t.artist} – ${t.title}`;
      if (data.autoAdd) add(t);
    } else hint = '노래를 찾지 못했어요. 노랫소리가 더 크게 들리는 곳에서 다시 해 보세요.';
  } catch (e) {
    hint = job.signal.aborted ? '듣기를 멈췄어요' : e instanceof TypeError ? '인터넷 연결을 확인하고 다시 해 주세요.' : e.message;
  }
  listening = null; btn.classList.remove('on'); btn.style.setProperty('--level', 0);
  $('listenLabel').textContent = '듣고 찾기'; $('listenHint').textContent = hint;
};

let searching;
$('searchForm').onsubmit = async e => {
  e.preventDefault();
  const q = $('q').value.trim();
  if (!q) { results = data.recent; resultsTitle = '최근에 찾은 노래'; return draw(); }
  searching?.abort(); const job = searching = new AbortController();
  $('resultsTitle').textContent = '찾는 중…'; $('results').replaceChildren();
  try {
    const found = await search(q, job.signal);
    if (job.signal.aborted) return;
    results = found; resultsTitle = `'${q}' 검색 결과`; draw();
    if (!found.length) $('resultsTitle').textContent = `'${q}'에 맞는 노래가 없어요.`;
  } catch (err) { if (!job.signal.aborted) { results = []; $('resultsTitle').textContent = err.message; } }
};

$('target').onchange = async e => {
  if (e.target.value === 'new') { await createList(); return draw(); }
  data.target = open = e.target.value; save(); draw();
};
$('autoAdd').onchange = e => { data.autoAdd = e.target.checked; save(); };
$('newList').onclick = createList;
document.querySelectorAll('nav button').forEach(b => b.onclick = () => { document.body.dataset.tab = b.dataset.go; scrollTo(0, 0); draw(); });

/* ---------- 다른 앱으로 옮기기 ---------- */
const move = $('move'), body = $('moveBody');
let moveRun = 0; // 창을 닫으면 진행 중이던 작업을 멈춘다
move.onclose = () => moveRun++;
const closeBtn = (text = '닫기') => h('button', { className: 'text', textContent: text, onclick: () => move.close() });
const title = text => h('h2', { id: 'moveTitle', textContent: text });
const download = (name, text, type) => {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name.replace(/[\\/:*?"<>|]/g, '_') });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

function openMove(p) {
  // 로그인 창은 누른 직후에만 열 수 있어서 미리 불러 둔다
  if (settings.googleId) preloadGoogle().catch(() => {});
  if (settings.appleToken) preloadApple(settings.appleToken).catch(() => {});
  const dest = (name, note, onclick) => h('button', { onclick }, name, h('small', { textContent: note }));
  const account = (svc, note) => dest(svc.name, settings[svc.key] ? note : '아직 연결되지 않았어요', () => settings[svc.key] ? startMove(p, svc) : (move.close(), openSettings(svc.key)));
  body.replaceChildren(title(`'${p.name}' ${p.tracks.length}곡 옮기기`), h('div', { className: 'dest' },
    account(spotifyTarget, '내 계정에 비공개 플레이리스트로 만들어요'),
    account(tidalTarget, '내 계정에 만들어요. 링크를 아는 사람은 볼 수 있어요'),
    account(appleTarget, '내 보관함에 플레이리스트로 만들어요'),
    account(youtubeTarget, '내 계정에 비공개 플레이리스트로 만들어요. 하루 100곡 정도까지 가능해요'),
    dest('그 밖의 앱', 'CSV 파일로 받아서 TuneMyMusic이나 Soundiiz 같은 이동 서비스에 올려요', () => download(p.name + '.csv', toCSV(p.tracks), 'text/csv')),
    dest('곡 목록 복사', '가수와 제목을 글자로 복사해요', async () => {
      try { await navigator.clipboard.writeText(p.tracks.map(t => `${t.artist} - ${t.title}`).join('\n')); toast('곡 목록을 복사했어요.'); move.close(); }
      catch { toast('복사하지 못했어요. CSV 파일을 이용해 주세요.'); }
    })), closeBtn());
  if (!move.open) move.showModal();
}

const showProgress = (text, max) => {
  const bar = h('progress', { max, value: 0 }), note = h('p', { textContent: text });
  body.replaceChildren(title(text), bar, note, closeBtn('그만하기'));
  return (n, s) => { bar.value = n; note.textContent = s; };
};
const showError = (e, retry) => body.replaceChildren(title('옮기지 못했어요'), h('p', { className: 'error', textContent: e instanceof TypeError ? '인터넷 연결을 확인하고 다시 해 주세요.' : e.message }),
  h('div', { className: 'actions' }, h('button', { className: 'primary', textContent: '이어서 하기', onclick: retry }), closeBtn()));

async function startMove(p, svc) {
  const run = ++moveRun;
  try {
    await svc.connect(settings, p.id);
    if (run !== moveRun) return;
    const step = showProgress(`${svc.name}에서 같은 곡 찾는 중`, p.tracks.length);
    const items = [];
    for (const [i, t] of p.tracks.entries()) {
      step(i, `${i + 1}/${p.tracks.length} ${t.title}`);
      // 이미 찾은 곡은 다시 검색하지 않는다 (YouTube는 하루 검색 횟수가 정해져 있다)
      let m = t[svc.field] ? { id: t[svc.field], level: 'sure' } : t.found?.[svc.field];
      if (!m) {
        m = await svc.match(t);
        if (m?.level === 'sure') t[svc.field] = m.id;
        else if (m) (t.found ||= {})[svc.field] = { id: m.id, title: m.title, artist: m.artist, level: 'maybe' };
        save();
      }
      if (run !== moveRun) return;
      items.push({ t, m });
    }
    review(p, svc, items);
  } catch (e) { if (run === moveRun) showError(e, () => startMove(p, svc)); }
}

function review(p, svc, items) {
  const rank = x => !x.m ? 0 : x.m.level === 'maybe' ? 1 : 2;
  const missing = items.filter(x => !x.m).length, maybe = items.filter(x => x.m?.level === 'maybe').length;
  const go = h('button', { className: 'primary' });
  const boxes = new Map();
  const count = () => { const n = [...boxes.values()].filter(b => b.checked).length; go.textContent = `${n}곡 ${svc.name}로 옮기기`; go.disabled = !n; };
  // 확인이 필요한 곡을 위로 올려 보여준다. 옮길 때는 원래 순서를 지킨다.
  const lines = [...items].sort((a, b) => rank(a) - rank(b)).map(x => {
    const box = h('input', { type: 'checkbox', checked: x.m?.level === 'sure', disabled: !x.m, onchange: count });
    boxes.set(x, box);
    return h('li', {}, h('label', { className: 'check info' }, box, h('div', { className: 'info' }, h('b', { textContent: x.t.title }), h('span', { textContent: x.t.artist }),
      !x.m ? h('em', { textContent: '찾지 못했어요' }) : x.m.level === 'maybe' && h('em', { textContent: `이 곡이 맞나요? ${x.m.artist} – ${x.m.title}` }))));
  });
  go.onclick = () => send(p, svc, items.filter(x => boxes.get(x).checked).map(x => {
    if (x.m.level === 'maybe') { x.t[svc.field] = x.m.id; save(); } // 직접 확인한 곡은 다음에 바로 옮긴다
    return x.m.id;
  }), { done: 0 });
  count();
  body.replaceChildren(title(`${svc.name}에서 찾은 결과`),
    h('p', { textContent: [`확실한 곡 ${items.length - missing - maybe}`, maybe && `확인이 필요한 곡 ${maybe}`, missing && `못 찾은 곡 ${missing}`].filter(Boolean).join(', ') }),
    h('div', { className: 'actions' }, go, closeBtn('취소')), h('ul', { className: 'tracks' }, ...lines));
}

// job에 어디까지 넣었는지 적어 두고, 중간에 실패하면 같은 플레이리스트에 이어서 넣는다
async function send(p, svc, ids, job) {
  const run = ++moveRun, step = showProgress(`${svc.name}에 넣는 중`, ids.length);
  try {
    await svc.connect(settings, p.id);
    job.list ||= await svc.create(p.name);
    while (job.done < ids.length) {
      if (run !== moveRun) return toast(`${job.done}곡까지 옮기고 멈췄어요.`);
      step(job.done, `${job.done}/${ids.length}곡`);
      const part = ids.slice(job.done, job.done + svc.batch);
      job.skipped = (job.skipped || 0) + ((await svc.add(job.list.id, part))?.skipped || 0);
      job.done += part.length;
    }
    if (run !== moveRun) return toast(`${job.done}곡을 옮겼어요.`);
    body.replaceChildren(title(`${ids.length - job.skipped}곡을 옮겼어요`), job.skipped ? h('p', { textContent: `${job.skipped}곡은 ${svc.name}에서 받지 않았어요.` }) : '', h('p', {}, link(`${svc.name}에서 '${p.name}' 열기`, job.list.url)), closeBtn());
  } catch (e) {
    if (run !== moveRun) return;
    showError(job.done ? new Error(`${job.done}곡까지 옮겼어요. ${e.message}`) : e, () => send(p, svc, ids, job));
  }
}

/* ---------- 설정, 백업 ---------- */
const KEYS = ['auddToken', 'spotifyId', 'tidalId', 'googleId', 'appleToken'];
function openSettings(focus) {
  KEYS.forEach(k => $(k).value = own[k] || '');
  $('manual').open = KEYS.indexOf(focus) > 0;
  $('redirect').textContent = redirectUri(); $('origin').textContent = location.origin;
  $('settings').returnValue = ''; $('settings').showModal(); if (focus) $(focus).focus();
}
$('openSettings').onclick = () => openSettings();
$('settings').onclose = () => {
  if ($('settings').returnValue !== 'save') return;
  KEYS.forEach(k => own[k] = $(k).value.trim());
  localStorage[SETTINGS] = JSON.stringify(own); readSettings(); toast('설정을 저장했어요.');
};
$('backup').onclick = () => download(`음악 백업 ${new Date().toLocaleDateString('sv')}.json`, JSON.stringify({ app: 'music-app', playlists: data.playlists }, null, 1), 'application/json');
$('restore').onclick = () => $('restoreFile').click();
$('restoreFile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  let msg;
  try { const n = mergePlaylists(data.playlists, parseBackup(await file.text())); save(); draw(); msg = `${n}곡을 불러왔어요.`; }
  catch (err) { msg = err instanceof SyntaxError ? '백업 파일을 읽을 수 없어요.' : err.message; }
  $('settings').close(); toast(msg);
};

/* ---------- 시작 ---------- */
draw();
if (!localStorage[DATA]) save();
finishLogin().then(back => {
  const p = back && listById(back.playlistId);
  if (!p) return;
  document.body.dataset.tab = 'lists'; open = p.id; draw(); move.showModal();
  startMove(p, back.svc === 'tidal' ? tidalTarget : spotifyTarget);
}, e => toast(e.message));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
