// 플레이리스트를 Spotify / TIDAL / Apple Music / YouTube(=YouTube Music) 계정으로 옮기기
import { isoMs, pickBest } from './lib.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');

/* ---------- Spotify, TIDAL 공통: PKCE 로그인 ---------- */
const OAUTH = {
  spotify: { name: 'Spotify', authorize: 'https://accounts.spotify.com/authorize', token: 'https://accounts.spotify.com/api/token', scope: 'playlist-modify-private' },
  tidal: { name: 'TIDAL', authorize: 'https://login.tidal.com/authorize', token: 'https://auth.tidal.com/v1/oauth2/token', scope: 'user.read search.read playlists.read playlists.write' },
};
const saved = svc => JSON.parse(localStorage['music-app.' + svc] || '{}');
export const forget = svc => localStorage.removeItem('music-app.' + svc);
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function login(svc, clientId, playlistId) {
  const verifier = b64(crypto.getRandomValues(new Uint8Array(48))), state = b64(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.login = JSON.stringify({ svc, verifier, state, playlistId, clientId });
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  location.href = OAUTH[svc].authorize + '?' + new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: redirectUri(), state,
    scope: OAUTH[svc].scope, code_challenge_method: 'S256', code_challenge: challenge,
  });
  return new Promise(() => {}); // 페이지를 떠난다
}
const connected = async (svc, clientId, playlistId) => {
  const t = saved(svc);
  if (!t.refresh || t.clientId !== clientId) await login(svc, clientId, playlistId);
};

async function tokenRequest(svc, clientId, params) {
  const r = await fetch(OAUTH[svc].token, { method: 'POST', body: new URLSearchParams({ client_id: clientId, ...params }) });
  if (!r.ok) {
    if (r.status < 500) forget(svc);
    throw new Error(`${OAUTH[svc].name} 로그인에 실패했어요. 다시 시도해 주세요.`);
  }
  const d = await r.json();
  localStorage['music-app.' + svc] = JSON.stringify({ clientId, access: d.access_token, refresh: d.refresh_token || saved(svc).refresh, until: Date.now() + (d.expires_in - 60) * 1000 });
  return d.access_token;
}

// 로그인 후 돌아왔을 때 호출. 옮기려던 서비스와 플레이리스트 id를 돌려준다.
export async function finishLogin() {
  const q = new URLSearchParams(location.search);
  if (!q.has('state') || !sessionStorage.login) return null;
  const s = JSON.parse(sessionStorage.login), name = OAUTH[s.svc].name;
  sessionStorage.removeItem('login');
  history.replaceState(null, '', redirectUri());
  if (q.get('state') !== s.state) throw new Error(`${name} 로그인을 확인하지 못했어요. 다시 시도해 주세요.`);
  if (!q.has('code')) throw new Error(`${name} 로그인이 취소됐어요.`);
  await tokenRequest(s.svc, s.clientId, { grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri(), code_verifier: s.verifier });
  return s;
}

async function api(svc, url, body, type = 'application/json') {
  const name = OAUTH[svc].name;
  for (let i = 0; ; i++) {
    const t = saved(svc);
    const access = Date.now() < t.until ? t.access : await tokenRequest(svc, t.clientId, { grant_type: 'refresh_token', refresh_token: t.refresh });
    const r = await fetch(url, {
      method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + access, ...(body && { 'Content-Type': type }) }, body: body && JSON.stringify(body),
    });
    if (r.ok) return r.json();
    if (r.status === 429 && i < 3) { await sleep(Math.min(30, Number(r.headers.get('Retry-After')) || 3 * (i + 1)) * 1000); continue; }
    if (r.status === 401) { forget(svc); throw new Error(`${name} 로그인이 만료됐어요. 다시 시도해 주세요.`); }
    if (r.status === 403) throw new Error(svc === 'spotify' ? 'Spotify가 요청을 거부했어요. 앱을 만든 계정이 Premium인지, 로그인한 계정이 User Management에 있는지 확인해야 해요.' : 'TIDAL이 요청을 거부했어요. 앱 권한 설정을 확인해야 해요.');
    if (r.status === 429) throw new Error(`${name} 요청 한도에 걸렸어요. 잠시 뒤 이어서 해 주세요.`);
    throw new Error(`${name} 오류 (${r.status})`);
  }
}

/* ---------- Spotify ---------- */
const spotify = (path, body) => api('spotify', 'https://api.spotify.com/v1/' + path, body);

export const spotifyTarget = {
  name: 'Spotify', field: 'spotify', key: 'spotifyId', batch: 100,
  connect: (settings, playlistId) => connected('spotify', settings.spotifyId, playlistId),
  async match(track) {
    const find = async q => (await spotify('search?' + new URLSearchParams({ q: q.slice(0, 250), type: 'track', limit: 10 }))).tracks.items.filter(Boolean)
      .map(x => ({ id: x.uri, title: x.name, artist: x.artists.map(a => a.name).join(', '), duration: x.duration_ms }));
    if (track.isrc) {
      const hit = (await find('isrc:' + track.isrc))[0];
      if (hit) return { ...hit, level: 'sure' };
    }
    return pickBest(track, await find(`${track.title} ${track.artist}`));
  },
  async create(name) {
    const p = await spotify('me/playlists', { name, public: false });
    return { id: p.id, url: p.external_urls?.spotify || 'https://open.spotify.com/playlist/' + p.id };
  },
  add: (id, uris) => spotify(`playlists/${id}/items`, { uris }),
};

/* ---------- TIDAL ---------- */
const tidal = (path, body) => api('tidal', 'https://openapi.tidal.com/v2/' + path, body, 'application/vnd.api+json');
const many = d => [d.data || []].flat();
async function tidalTracks(filter) {
  const d = await tidal('tracks?' + new URLSearchParams([...filter, ['include', 'artists'], ['countryCode', 'KR']]));
  const names = new Map((d.included || []).filter(x => x.type === 'artists').map(x => [x.id, x.attributes?.name]));
  return many(d).map(x => ({
    id: x.id, title: x.attributes.title + (x.attributes.version ? ` (${x.attributes.version})` : ''), duration: isoMs(x.attributes.duration),
    artist: many(x.relationships?.artists || {}).map(a => names.get(a.id)).filter(Boolean).join(', '),
  }));
}

export const tidalTarget = {
  name: 'TIDAL', field: 'tidal', key: 'tidalId', batch: 50,
  connect: (settings, playlistId) => connected('tidal', settings.tidalId, playlistId),
  async match(track) {
    if (track.isrc) {
      const hit = (await tidalTracks([['filter[isrc]', track.isrc]]))[0];
      if (hit) return { ...hit, level: 'sure' };
    }
    const q = `${track.title} ${track.artist}`.replace(/[/\\]/g, ' ').slice(0, 256);
    const d = await tidal('searchResults?' + new URLSearchParams({ 'filter[query]': q, include: 'tracks', countryCode: 'KR' }));
    const ids = many(d).flatMap(x => many(x.relationships?.tracks || {})).slice(0, 10).map(x => x.id);
    return ids.length ? pickBest(track, await tidalTracks(ids.map(id => ['filter[id]', id]))) : null;
  },
  async create(name) {
    // TIDAL API에는 비공개가 없어서, 링크를 아는 사람만 볼 수 있게 만든다
    const { data } = await tidal('playlists', { data: { type: 'playlists', attributes: { name, accessType: 'UNLISTED' } } });
    return { id: data.id, url: 'https://tidal.com/playlist/' + data.id };
  },
  async add(id, ids) {
    const d = await tidal(`playlists/${id}/relationships/items`, { data: ids.map(x => ({ id: x, type: 'tracks' })) });
    return { skipped: d.meta?.skipped?.length || 0 };
  },
};

/* ---------- Apple Music (MusicKit 로그인) ---------- */
const script = src => new Promise((ok, no) => document.head.append(Object.assign(document.createElement('script'), { src, onload: ok, onerror: no })));
let kit, storefront;
export const preloadApple = token => kit ||= (async () => {
  try {
    await script('https://js-cdn.music.apple.com/musickit/v3/musickit.js');
    return await window.MusicKit.configure({ developerToken: token, app: { name: 'Music:mark', build: '1' } });
  } catch { kit = null; throw new Error('Apple Music을 불러오지 못했어요. 연결 토큰이 만료됐을 수도 있어요.'); }
})();
const expired = jwt => { try { return JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000 < Date.now(); } catch { return false; } };
async function apple(path, body, tries = 0) {
  const music = await kit;
  const r = await fetch('https://api.music.apple.com/v1/' + path, {
    method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + music.developerToken, 'Music-User-Token': music.musicUserToken, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  if (r.ok) return r.status === 204 ? {} : r.json();
  if (r.status === 404 && !body) return { data: [] };
  if (r.status === 401) {
    if (expired(music.developerToken)) throw new Error('Apple Music 연결 토큰이 만료됐어요. 새로 만들어야 해요.');
    // 새로 만든 키는 Apple 서버에 다 퍼질 때까지 가끔 거부된다. 거부된 요청은 처리되지 않으므로 다시 보내도 겹치지 않는다
    if (tries < 4) { await sleep(1000 * (tries + 1)); return apple(path, body, tries + 1); }
    throw new Error('Apple Music이 연결을 거부했어요. 잠시 뒤 이어서 해 주세요.');
  }
  if (r.status === 403) { await music.unauthorize().catch(() => {}); throw new Error('Apple Music 로그인을 다시 해 주세요. Apple Music을 구독 중인 계정이어야 해요.'); }
  if (r.status === 429) throw new Error('Apple Music 요청 한도에 걸렸어요. 잠시 뒤 이어서 해 주세요.');
  throw new Error(`Apple Music 오류 (${r.status})`);
}
const appleSong = x => ({ id: x.id, title: x.attributes.name, artist: x.attributes.artistName, duration: x.attributes.durationInMillis });

export const appleTarget = {
  name: 'Apple Music', field: 'appleMusic', key: 'appleToken', batch: 100,
  async connect(settings) {
    const music = await preloadApple(settings.appleToken);
    if (!music.isAuthorized) await music.authorize().catch(() => { throw new Error('Apple Music 로그인이 취소됐어요.'); });
    if (!music.isAuthorized) throw new Error('Apple Music 로그인이 취소됐어요.');
    storefront ||= (await apple('me/storefront')).data[0]?.id || 'kr';
  },
  async match(track) {
    const base = `catalog/${storefront}/`;
    for (const path of [track.apple && `songs?ids=${encodeURIComponent(track.apple)}`, track.isrc && `songs?filter[isrc]=${encodeURIComponent(track.isrc)}`]) {
      const hit = path && (await apple(base + path)).data?.[0];
      if (hit) return { ...appleSong(hit), level: 'sure' };
    }
    const d = await apple(base + 'search?' + new URLSearchParams({ term: `${track.title} ${track.artist}`, types: 'songs', limit: 10 }));
    return pickBest(track, (d.results?.songs?.data || []).map(appleSong));
  },
  async create(name) {
    const { data } = await apple('me/library/playlists', { attributes: { name } });
    return { id: data[0].id, url: 'https://music.apple.com/library/playlist/' + data[0].id };
  },
  add: (id, ids) => apple(`me/library/playlists/${id}/tracks`, { data: ids.map(x => ({ id: x, type: 'songs' })) }),
};

/* ---------- YouTube (Google 로그인 팝업) ---------- */
let gis, google_ = { token: '', until: 0, clientId: '' };
// 클릭 직후 팝업을 열 수 있도록 창을 열 때 미리 불러 둔다
export const preloadGoogle = () => gis ||= script('https://accounts.google.com/gsi/client').catch(() => { gis = null; throw new Error('Google 로그인을 불러오지 못했어요.'); });

async function youtube(path, params, body) {
  const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}?` + new URLSearchParams(params), {
    method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + google_.token, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  if (r.ok) return r.json();
  const reason = (await r.json().catch(() => ({}))).error?.errors?.[0]?.reason || '';
  if (r.status === 401) { google_.token = ''; throw new Error('Google 로그인이 만료됐어요. 다시 시도해 주세요.'); }
  if (/quota|rateLimit/i.test(reason)) throw new Error('오늘의 YouTube 사용 한도를 다 썼어요. 한도는 한국 시간 오후 4~5시쯤 초기화돼요.');
  if (reason === 'youtubeSignupRequired') throw new Error('이 Google 계정에 YouTube 채널이 없어요. YouTube에서 채널을 먼저 만들어 주세요.');
  throw new Error(`YouTube 오류 (${r.status}${reason && ', ' + reason})`);
}
const unescape_ = s => new DOMParser().parseFromString(s, 'text/html').documentElement.textContent;

export const youtubeTarget = {
  name: 'YouTube Music', field: 'youtube', key: 'googleId', batch: 1,
  async connect(settings) {
    if (google_.clientId === settings.googleId && google_.token && Date.now() < google_.until) return;
    await preloadGoogle();
    await new Promise((ok, no) => window.google.accounts.oauth2.initTokenClient({
      client_id: settings.googleId, scope: 'https://www.googleapis.com/auth/youtube',
      callback: r => {
        if (!r.access_token) return no(new Error('Google 로그인에 실패했어요.'));
        google_ = { token: r.access_token, until: Date.now() + (r.expires_in - 60) * 1000, clientId: settings.googleId }; ok();
      },
      error_callback: e => no(new Error(e.type === 'popup_failed_to_open' ? '로그인 팝업이 막혔어요. 팝업을 허용하고 다시 눌러 주세요.' : 'Google 로그인이 취소됐어요.')),
    }).requestAccessToken());
  },
  async match(track) {
    const d = await youtube('search', { part: 'snippet', type: 'video', videoCategoryId: 10, maxResults: 8, q: `${track.artist} ${track.title}` });
    return pickBest(track, d.items.map(x => ({
      id: x.id.videoId, title: unescape_(x.snippet.title), artist: unescape_(x.snippet.channelTitle), video: true,
      official: / - Topic$/.test(x.snippet.channelTitle),
    })));
  },
  async create(name) {
    const p = await youtube('playlists', { part: 'snippet,status' }, { snippet: { title: name }, status: { privacyStatus: 'private' } });
    return { id: p.id, url: 'https://music.youtube.com/playlist?list=' + p.id };
  },
  add: (playlistId, [videoId]) => youtube('playlistItems', { part: 'snippet' }, { snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } } }),
};
