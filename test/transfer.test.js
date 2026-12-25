import test from 'node:test';
import assert from 'node:assert/strict';

const token = exp => 'x.' + Buffer.from(JSON.stringify({ exp })).toString('base64url') + '.y';
const now = Date.now() / 1000;
const music = { isAuthorized: true, musicUserToken: 'u', developerToken: '', unauthorize: async () => {} };
globalThis.window = { MusicKit: { configure: async () => music } };
globalThis.document = { createElement: () => ({}), head: { append: s => s.onload() } };
const { appleTarget, preloadApple } = await import('../transfer.js');
await preloadApple('t');

// 정해 둔 상태 코드를 차례로 돌려주고, 기다리는 시간은 건너뛴다
async function run(statuses, exp, job) {
  const realFetch = globalThis.fetch, realTimeout = globalThis.setTimeout, calls = [];
  music.developerToken = token(exp);
  globalThis.setTimeout = f => realTimeout(f, 0);
  globalThis.fetch = async (url, o) => {
    calls.push(o.method + ' ' + url);
    const status = statuses[Math.min(calls.length, statuses.length) - 1];
    return new Response(status === 204 ? null : JSON.stringify({ data: [{ id: 'kr' }] }), { status });
  };
  try { return { value: await job(), calls }; } catch (error) { return { error, calls }; }
  finally { globalThis.fetch = realFetch; globalThis.setTimeout = realTimeout; }
}

test('Apple이 잠깐 거부하면 다시 시도한다', async () => {
  const r = await run([401, 401, 204], now + 3600, () => appleTarget.add('p', ['1']));
  assert.equal(r.error, undefined);
  assert.equal(r.calls.length, 3);
});
test('계속 거부하면 멈추고, 유효한 토큰을 만료됐다고 하지 않는다', async () => {
  const r = await run([401], now + 3600, () => appleTarget.add('p', ['1']));
  assert.equal(r.calls.length, 5);
  assert.doesNotMatch(r.error.message, /만료/);
  assert.match(r.error.message, /잠시 뒤/);
});
test('정말 만료된 토큰이면 다시 시도하지 않고 만료를 알린다', async () => {
  const r = await run([401], now - 60, () => appleTarget.add('p', ['1']));
  assert.equal(r.calls.length, 1);
  assert.match(r.error.message, /만료/);
});
test('401이 아닌 오류는 다시 보내지 않는다', async () => {
  const r = await run([500], now + 3600, () => appleTarget.add('p', ['1']));
  assert.equal(r.calls.length, 1);
});
