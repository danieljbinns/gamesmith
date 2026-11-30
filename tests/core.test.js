// Run: node tests/core.test.js
const assert = require('assert');
const G = require('../script.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
t('extractHtml pulls the fenced file', () => {
  const h = G.extractHtml('Sure!\n```html\n<!DOCTYPE html><html><body><script>1</script></body></html>\n```\nEnjoy');
  assert(h.startsWith('<!DOCTYPE html>') && h.trim().endsWith('</html>'));
});
t('extractHtml drops <think> blocks', () => assert(!/think/.test(G.extractHtml('<think>```html\nno```</think>```html\n<html><script></script></html>\n```'))));
t('isComplete detects truncation', () => { assert(G.isComplete('<html><body></body></html>')); assert(!G.isComplete('<html><script>let a=')); });
t('parseSSE handles split chunks', () => {
  const ev = 'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Hel' } }] }) + '\n\ndata: ' + JSON.stringify({ choices: [{ delta: { content: 'lo' } }] }) + '\n\ndata: [DONE]\n\n';
  let buf = '', out = '', done = false;
  for (let i = 0; i < ev.length; i += 7) { const r = G.parseSSE(buf, ev.slice(i, i + 7)); buf = r.buf; out += r.deltas.join(''); done = done || r.done; }
  assert.strictEqual(out, 'Hello'); assert(done);
});
t('extractJson finds the object amid prose', () => assert.deepStrictEqual(G.extractJson('Here: {"a":{"b":"}"},"c":[1]} thanks'), { a: { b: '}' }, c: [1] }));
t('b64url round trip', () => { const b = new Uint8Array([0, 255, 62, 63, 1, 2, 3]); assert.deepStrictEqual(Array.from(G.unb64url(G.b64url(b))), Array.from(b)); assert(!/[+/=]/.test(G.b64url(b))); });
t('cutBackground clears the white border but keeps the sprite', () => {
  const w = 20, h = 20, d = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 6; y < 14; y++) for (let x = 6; x < 14; x++) { const i = (y * w + x) * 4; d[i] = 200; d[i + 1] = 30; d[i + 2] = 30; }
  G.cutBackground(d, w, h);
  assert.strictEqual(d[3], 0); assert.strictEqual(d[(10 * w + 10) * 4 + 3], 255);
});
t('buildDoc injects the harness and assets', () => {
  const doc = G.buildDoc('<!DOCTYPE html><html><head></head><body><script>go()</script></body></html>', { player: 'data:image/png;base64,AA' }, true);
  assert(/window\.ASSETS/.test(doc) && /data:image\/png;base64,AA/.test(doc) && doc.indexOf('ASSETS') < doc.indexOf('go()'));
});
console.log(n + ' tests passed');
