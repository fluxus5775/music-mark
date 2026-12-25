// 노래 찾기: 마이크 녹음 → AudD, 검색어 → iTunes(막히면 Deezer)
import { encodeWav, fromAudd, fromDeezer, fromItunes } from './lib.js';

const SECONDS = 9;

// onLevel(0~1 음량, 0~1 진행률)
export async function record(onLevel, signal) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('마이크는 https 주소에서만 쓸 수 있어요.');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (e) {
    throw new Error(e.name === 'NotAllowedError' ? '마이크 권한이 꺼져 있어요. 브라우저의 사이트 설정에서 마이크를 허용해 주세요.'
      : '마이크를 찾을 수 없어요. 연결을 확인해 주세요.');
  }
  const ctx = new AudioContext();
  let frame;
  try {
    signal.throwIfAborted();
    await ctx.resume();
    const meter = ctx.createAnalyser();
    ctx.createMediaStreamSource(stream).connect(meter);
    const buf = new Float32Array(meter.fftSize), start = performance.now();
    let peak = 0;
    const tick = () => {
      meter.getFloatTimeDomainData(buf);
      const rms = Math.sqrt(buf.reduce((s, x) => s + x * x, 0) / buf.length);
      peak = Math.max(peak, rms);
      onLevel(Math.min(1, rms * 5), Math.min(1, (performance.now() - start) / (SECONDS * 1000)));
      frame = requestAnimationFrame(tick);
    };
    tick();
    const rec = new MediaRecorder(stream), chunks = [];
    rec.ondataavailable = e => chunks.push(e.data);
    const stopped = new Promise(ok => rec.onstop = ok);
    rec.start();
    await new Promise((ok, no) => {
      const timer = setTimeout(ok, SECONDS * 1000);
      signal.addEventListener('abort', () => { clearTimeout(timer); no(signal.reason); }, { once: true });
    }).finally(() => rec.stop());
    await stopped;
    if (peak < 0.0005) throw new Error('소리가 거의 들리지 않았어요. 스피커 가까이에서 다시 해 주세요.');
    const raw = new Blob(chunks, { type: rec.mimeType });
    return await toWav(raw, ctx).catch(() => raw);
  } finally {
    cancelAnimationFrame(frame);
    stream.getTracks().forEach(t => t.stop());
    ctx.close();
  }
}

// 브라우저마다 녹음 형식이 달라서 WAV 하나로 맞춘다
async function toWav(blob, ctx) {
  const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
  const rate = 22050, off = new OfflineAudioContext(1, Math.ceil(audio.duration * rate), rate);
  const src = off.createBufferSource();
  src.buffer = audio; src.connect(off.destination); src.start();
  return encodeWav((await off.startRendering()).getChannelData(0), rate);
}

export async function recognize(blob, token, signal) {
  const form = new FormData();
  form.append('api_token', token || 'test');
  form.append('return', 'apple_music,spotify');
  form.append('market', 'kr');
  form.append('file', blob, blob.type === 'audio/wav' ? 'clip.wav' : 'clip');
  const d = await (await fetch('https://api.audd.io/', { method: 'POST', body: form, signal })).json();
  if (d.status === 'error') {
    const code = d.error?.error_code;
    if (code === 900) throw new Error('AudD 토큰이 맞지 않아요. 설정에서 다시 확인해 주세요.');
    if (code === 901 || code === 902) throw new Error(token ? 'AudD 사용 한도를 다 썼어요.' : '오늘의 체험 횟수를 다 썼어요. 설정에서 AudD 토큰을 넣으면 계속 쓸 수 있어요.');
    if (code === 300) return null;
    throw new Error('노래 인식 서비스 오류: ' + (d.error?.error_message || code));
  }
  return d.result?.title ? fromAudd(d.result) : null;
}

export async function search(q, signal) {
  try {
    const r = await fetch('https://itunes.apple.com/search?' + new URLSearchParams({ term: q, country: 'KR', media: 'music', entity: 'song', limit: 25 }), { signal });
    if (!r.ok) throw new Error(r.status);
    const list = (await r.json()).results.map(fromItunes);
    if (list.length) return list;
  } catch (e) { if (signal?.aborted) throw e; }
  return (await deezer('search?limit=25&q=' + encodeURIComponent(q))).data.map(fromDeezer);
}

// Deezer 미리듣기 주소는 금방 만료돼서 재생할 때마다 새로 받는다
export const previewUrl = async t => t.deezerId ? (await deezer('track/' + t.deezerId)).preview : t.preview;

// Deezer는 JSONP만 지원한다. 남의 스크립트가 앱의 저장 데이터에 닿지 않도록 격리된 iframe에서 실행한다.
function deezer(path) {
  return new Promise((ok, no) => {
    const f = document.createElement('iframe');
    f.sandbox = 'allow-scripts'; f.hidden = true;
    const url = 'https://api.deezer.com/' + path + (path.includes('?') ? '&' : '?') + 'output=jsonp&callback=cb';
    f.srcdoc = `<script>function cb(d){parent.postMessage(d,'*')}</script><script src="${url.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></script>`;
    const end = (fn, v) => { clearTimeout(timer); removeEventListener('message', on); f.remove(); fn(v); };
    const on = e => { if (e.source === f.contentWindow) e.data?.error ? end(no, new Error('검색 서비스 오류')) : end(ok, e.data); };
    const timer = setTimeout(() => end(no, new Error('검색 서비스에 연결하지 못했어요. 잠시 뒤 다시 해 주세요.')), 10000);
    addEventListener('message', on);
    document.body.append(f);
  });
}
