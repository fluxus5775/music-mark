// 플레이리스트를 Spotify / YouTube(=YouTube Music) 계정으로 옮기기
import { pickBest } from './lib.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');

/* ---------- Spotify (PKCE 로그인) ---------- */
const TOKEN = 'music-app.spotify';
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function spotifyLogin(clientId, playlistId) {
  const verifier = b64(crypto.getRandomValues(new Uint8Array(48))), state = b64(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.spotifyLogin = JSON.stringify({ verifier, state, playlistId, clientId });
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  location.href = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: redirectUri(), state,
    scope: 'playlist-modify-private', code_challenge_method: 'S256', code_challenge: challenge,
  });
  return new Promise(() => {}); // 페이지를 떠난다
}

async function tokenRequest(clientId, params) {
  const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', body: new URLSearchParams({ client_id: clientId, ...params }) });
  if (!r.ok) throw new Error('Spotify 로그인에 실패했어요. 다시 시도해 주세요.');
  const d = await r.json(), old = JSON.parse(localStorage[TOKEN] || '{}');
  localStorage[TOKEN] = JSON.stringify({ clientId, access: d.access_token, refresh: d.refresh_token || old.refresh, until: Date.now() + (d.expires_in - 60) * 1000 });
  return d.access_token;
}

// 로그인 후 돌아왔을 때 호출. 옮기려던 플레이리스트 id를 돌려준다.
export async function finishSpotifyLogin() {
  const q = new URLSearchParams(location.search);
  if (!q.has('state') || !sessionStorage.spotifyLogin) return null;
  const saved = JSON.parse(sessionStorage.spotifyLogin);
  sessionStorage.removeItem('spotifyLogin');
  history.replaceState(null, '', redirectUri());
  if (q.get('state') !== saved.state) throw new Error('Spotify 로그인을 확인하지 못했어요. 다시 시도해 주세요.');
  if (!q.has('code')) throw new Error('Spotify 로그인이 취소됐어요.');
  await tokenRequest(saved.clientId, { grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri(), code_verifier: saved.verifier });
  return saved.playlistId;
}

export const forgetSpotify = () => localStorage.removeItem(TOKEN);

async function spotify(path, body) {
  for (let i = 0; ; i++) {
    const t = JSON.parse(localStorage[TOKEN] || '{}');
    const access = Date.now() < t.until ? t.access : await tokenRequest(t.clientId, { grant_type: 'refresh_token', refresh_token: t.refresh });
    const r = await fetch('https://api.spotify.com/v1/' + path, {
      method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + access, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    if (r.ok) return r.json();
    if (r.status === 429 && i < 3) { await sleep(Math.min(30, Number(r.headers.get('Retry-After')) || 3 * (i + 1)) * 1000); continue; }
    if (r.status === 401) { forgetSpotify(); throw new Error('Spotify 로그인이 만료됐어요. 다시 시도해 주세요.'); }
    if (r.status === 403) throw new Error('Spotify가 요청을 거부했어요. 앱을 만든 계정이 Premium인지, 로그인한 계정이 User Management에 있는지 확인해 주세요.');
    if (r.status === 429) throw new Error('Spotify 요청 한도에 걸렸어요. 잠시 뒤 이어서 해 주세요.');
    throw new Error(`Spotify 오류 (${r.status})`);
  }
}

export const spotifyTarget = {
  name: 'Spotify', field: 'spotify', batch: 100,
  async connect(settings, playlistId) {
    const t = JSON.parse(localStorage[TOKEN] || '{}');
    if (!t.refresh || t.clientId !== settings.spotifyId) await spotifyLogin(settings.spotifyId, playlistId);
  },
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

/* ---------- YouTube (Google 로그인 팝업) ---------- */
let gis, google_ = { token: '', until: 0, clientId: '' };
// 클릭 직후 팝업을 열 수 있도록 창을 열 때 미리 불러 둔다
export const preloadGoogle = () => gis ||= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client'; s.onload = ok;
  s.onerror = () => { gis = null; no(new Error('Google 로그인을 불러오지 못했어요.')); };
  document.head.append(s);
});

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
  name: 'YouTube Music', field: 'youtube', batch: 1,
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
