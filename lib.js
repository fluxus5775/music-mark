// 브라우저 API에 의존하지 않는 순수 함수들 (test/lib.test.js에서 검사)

const flat = s => (s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// "(feat. ...)", "[MV]", "- Remastered 2011" 같은 꼬리표를 뗀 제목
export const norm = s => {
  const cut = (s || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s-\s.*(remaster|version|edit|mix|ver\.?).*$/i, ' ');
  return flat(cut) || flat(s);
};

const VARIANTS = [
  /(?<![a-z])(inst|instrumental|karaoke|mr)(?![a-z])|노래방|반주/i, /(?<![a-z])cover(?![a-z])|커버/i,
  /(?<![a-z])live(?![a-z])|라이브/i, /(?<![a-z])remix(?![a-z])|리믹스/i,
  /sped ?up|slowed|nightcore/i, /reaction|리액션/i, /1 ?hour|1시간/i,
];
const sameVariant = (a, b) => VARIANTS.every(re => re.test(a) === re.test(b));

const overlaps = (a, b) => a === b || (Math.min(a.length, b.length) > 2 && (a.includes(b) || b.includes(a)));

// 'sure' = 같은 곡으로 봐도 됨, 'maybe' = 사람이 확인해야 함
export function judge(track, cand) {
  const title = overlaps(norm(track.title), norm(cand.title)) ||
    (cand.video && flat(cand.title).includes(norm(track.title)));
  const where = flat(cand.artist + (cand.video ? ' ' + cand.title : ''));
  const artist = (track.artist || '').split(/,|&|\/|\bfeat\.?|\bx\b/i).map(flat).filter(Boolean).some(a => where.includes(a));
  const close = !!(track.duration && cand.duration && Math.abs(track.duration - cand.duration) <= 3000);
  const sure = sameVariant(track.title, cand.title) && ((title && (artist || close)) || (artist && close));
  return { level: sure ? 'sure' : 'maybe', score: (sure ? 10 : 0) + (title ? 3 : 0) + (artist ? 2 : 0) + (close ? 2 : 0) + (cand.official ? 1 : 0) };
}

export function pickBest(track, cands) {
  let best = null;
  for (const c of cands) {
    const j = judge(track, c);
    if (!best || j.score > best.score) best = { ...c, ...j };
  }
  return best;
}

export const trackKey = t => t.isrc ? 'isrc:' + t.isrc : norm(t.title) + '|' + flat(t.artist);
export const sameTrack = (a, b) =>
  (a.isrc && a.isrc === b.isrc) || (a.title === b.title && a.artist === b.artist) ||
  (flat(a.title) === flat(b.title) && flat(a.artist) === flat(b.artist));

export function toCSV(tracks) {
  // 스프레드시트에서 수식으로 실행되지 않도록 앞에 '를 붙인다
  const q = v => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  return '\ufeff' + [['Title', 'Artist', 'Album', 'ISRC'], ...tracks.map(t => [t.title, t.artist, t.album, t.isrc])]
    .map(r => r.map(q).join(',')).join('\r\n');
}

const https = u => /^https:\/\//i.test(u || '') ? u : '';

export const cleanTrack = t => ({
  title: String(t.title || ''), artist: String(t.artist || ''), album: String(t.album || ''),
  isrc: String(t.isrc || ''), duration: Number(t.duration) || 0,
  art: https(t.art), preview: https(t.preview), deezerId: Number(t.deezerId) || 0,
  spotify: String(t.spotify || ''), youtube: String(t.youtube || ''), tidal: String(t.tidal || ''),
  appleMusic: String(t.appleMusic || ''), apple: String(t.apple || ''), // apple: 한국 스토어의 곡 번호 (다른 나라 계정이면 다시 찾는다) link: https(t.link),
});

export function fromAudd(r) {
  const a = r.apple_music, s = r.spotify;
  return cleanTrack({
    title: a?.name || r.title, artist: a?.artistName || r.artist, album: a?.albumName || r.album,
    isrc: a?.isrc || s?.external_ids?.isrc, duration: a?.durationInMillis || s?.duration_ms,
    art: a?.artwork?.url?.replace('{w}x{h}', '300x300') || s?.album?.images?.[0]?.url,
    preview: a?.previews?.[0]?.url, spotify: s?.uri, apple: a?.playParams?.id, link: a?.url || r.song_link,
  });
}
export const fromItunes = r => cleanTrack({
  title: r.trackName, artist: r.artistName, album: r.collectionName, duration: r.trackTimeMillis,
  art: r.artworkUrl100?.replace('100x100', '300x300'), preview: r.previewUrl, apple: r.trackId, link: r.trackViewUrl,
});
export const fromDeezer = r => cleanTrack({
  title: r.title, artist: r.artist?.name, album: r.album?.title, isrc: r.isrc, duration: r.duration * 1000,
  art: r.album?.cover_medium, preview: r.preview, deezerId: r.id, link: r.link,
});

export function parseBackup(text) {
  const d = JSON.parse(text);
  if (d?.app !== 'music-app' || !Array.isArray(d.playlists)) throw new Error('이 앱에서 만든 백업 파일이 아니에요.');
  return d.playlists.map(p => ({
    id: String(p.id), name: String(p.name || '이름 없는 플레이리스트'),
    tracks: (Array.isArray(p.tracks) ? p.tracks : []).map(cleanTrack).filter(t => t.title),
  }));
}

// 같은 id의 플레이리스트에는 없는 곡만 더하고, 처음 보는 플레이리스트는 새로 만든다
export function mergePlaylists(mine, theirs) {
  let added = 0;
  for (const p of theirs) {
    let to = mine.find(m => m.id === p.id);
    if (!to) mine.push(to = { ...p, tracks: [] });
    for (const t of p.tracks) if (!to.tracks.some(x => sameTrack(x, t))) { to.tracks.push(t); added++; }
  }
  return added;
}

export function encodeWav(samples, rate) {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return new Blob([v], { type: 'audio/wav' });
}

// ISO 8601 길이(PT3M53S)를 밀리초로
export const isoMs = s => { const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(s || ''); return m ? ((+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0)) * 1000 : 0; };
