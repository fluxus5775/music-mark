import test from 'node:test';
import assert from 'node:assert/strict';
import { isoMs, judge, mergePlaylists, parseBackup, pickBest, sameTrack, toCSV } from '../lib.js';

const t = { title: 'Good Day', artist: 'IU', duration: 233000 };
test('같은 곡은 확실, 다른 버전은 확인 필요', () => {
  assert.equal(judge(t, { title: 'Good Day', artist: 'IU', duration: 233500 }).level, 'sure');
  assert.equal(judge(t, { title: 'Good Day (Inst.)', artist: 'IU', duration: 233000 }).level, 'maybe');
  assert.equal(judge(t, { title: 'Good Day (Cover)', artist: 'Someone', duration: 233000 }).level, 'maybe');
  assert.equal(judge(t, { title: 'Good Day', artist: 'Nappy Roots', duration: 200000 }).level, 'maybe');
});
test('한글/영문 가수 이름이 달라도 제목과 길이가 같으면 확실', () =>
  assert.equal(judge({ title: '좋은 날', artist: '아이유', duration: 233563 }, { title: '좋은 날', artist: 'IU', duration: 233500 }).level, 'sure'));
test('유튜브는 공식 음원을 고르고 노래방은 피한다', () => {
  const v = (id, title, artist, official) => ({ id, title, artist, official, video: true });
  assert.equal(pickBest(t, [v('k', 'IU - Good Day 노래방', 'TJ'), v('m', 'IU(아이유) _ Good Day(좋은 날) MV', '1theK'), v('o', 'Good Day', 'IU - Topic', true)]).id, 'o');
});
test('한글·일본어 제목이 비지 않고 서로 다르게 구분된다', () => {
  assert.equal(sameTrack({ title: '밤편지', artist: '아이유' }, { title: '팔레트', artist: '아이유' }), false);
  assert.equal(pickBest(t, []), null);
});
test('CSV 따옴표와 수식 처리', () => {
  const csv = toCSV([{ title: 'Say "Hi", ok', artist: '=1+1' }]);
  assert.match(csv, /"Say ""Hi"", ok","'=1\+1"/);
});
test('백업을 두 번 불러와도 곡이 겹치지 않는다', () => {
  const file = JSON.stringify({ app: 'music-app', playlists: [{ id: 'a', name: 'x', tracks: [{ ...t, art: 'javascript:alert(1)' }] }] });
  const mine = [];
  assert.equal(mergePlaylists(mine, parseBackup(file)), 1);
  assert.equal(mergePlaylists(mine, parseBackup(file)), 0);
  assert.equal(mine[0].tracks[0].art, '');
  assert.throws(() => parseBackup('{}'));
});
test('TIDAL 길이 형식', () => { assert.equal(isoMs('PT3M53S'), 233000); assert.equal(isoMs('PT1H2S'), 3602000); assert.equal(isoMs(''), 0); });
