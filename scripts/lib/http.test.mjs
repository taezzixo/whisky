import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getMediaWiki } from '../sources/http.mjs';

test('위키미디어 바쁨 오류는 빈 결과가 아니라 실패로 본다', async () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify(calls < 2 ? { error: { code: 'cirrussearch-too-busy-error' } } : { query: { pages: { 1: { title: 'File:A.jpg' } } } })); };
  try {
    const r = await getMediaWiki('https://commons.wikimedia.org/w/api.php', { baseDelayMs: 1 });
    assert.equal(calls, 2);
    assert.equal(r.query.pages[1].title, 'File:A.jpg');
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'cirrussearch-too-busy-error' } }));
    await assert.rejects(getMediaWiki('https://commons.wikimedia.org/w/api.php', { baseDelayMs: 1, tries: 2 }), /too-busy/);
  } finally {
    globalThis.fetch = real;
  }
});
