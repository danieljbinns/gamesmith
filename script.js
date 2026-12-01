/* Gamesmith: describe a game, get a playable game you can share.
   Agents: Designer (text) -> Artist (image) -> Coder (text, streamed) -> Playtester (sandbox + vision) -> Fixer (text).
   Users pay from their own Pollen via Pollinations Pay (BYOP). No secrets in this file. */
(function (root) {
  'use strict';

  /* ===== Pure core (exported for tests) ===== */
  function extractHtml(text) {
    var t = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
    var fence = /```(?:html)?\s*\n([\s\S]*?)(?:```|$)/i.exec(t);
    var body = fence && /<(html|!doctype|canvas|script)/i.test(fence[1]) ? fence[1] : t;
    var a = body.search(/<!doctype html|<html[\s>]/i);
    if (a < 0) a = body.search(/<(head|body|canvas|script|style)[\s>]/i);
    if (a < 0) return null;
    var out = body.slice(a), end = out.search(/<\/html>/i);
    if (end >= 0) out = out.slice(0, end + 7);
    if (!/<script[\s>]/i.test(out)) return null;
    return out.trim();
  }
  /* Join a Classic continuation onto what we have, dropping code fences. */
  function closeHtml(prev, more) { return String(prev || '') + String(more || '').replace(/^\s*```(?:html)?\s*\n?/i, '').replace(/\n?```\s*$/, ''); }
  function isComplete(html) { return /<\/html>\s*$/i.test(html || '') || /<\/script>\s*(<\/body>)?\s*$/i.test(html || ''); }

  /* Harness injected before the game's own code. It runs inside the sandboxed iframe (opaque origin):
     reports errors, counts frames, takes canvas screenshots, simulates input, and shims storage. */
  var HARNESS = '(' + function () {
    var P = window.parent, frames = 0, errs = 0;
    function send(o) { o.__gs = 1; try { P.postMessage(o, '*'); } catch (e) {} }
    window.addEventListener('error', function (e) { if (errs++ < 20) send({ t: 'err', m: String(e.message || 'Error') + (e.lineno ? ' (line ' + e.lineno + ')' : '') }); });
    window.addEventListener('unhandledrejection', function (e) { if (errs++ < 20) send({ t: 'err', m: 'Unhandled promise: ' + String(e.reason && e.reason.message || e.reason) }); });
    var oe = console.error; console.error = function () { if (errs++ < 20) send({ t: 'err', m: 'console.error: ' + [].map.call(arguments, String).join(' ').slice(0, 300) }); return oe.apply(console, arguments); };
    var raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = function (cb) { return raf(function (ts) { frames++; cb(ts); }); };
    function mem() { var s = {}; return { getItem: function (k) { return k in s ? s[k] : null; }, setItem: function (k, v) { s[k] = String(v); }, removeItem: function (k) { delete s[k]; }, clear: function () { s = {}; }, key: function (i) { return Object.keys(s)[i] || null; }, get length() { return Object.keys(s).length; } }; }
    ['localStorage', 'sessionStorage'].forEach(function (n) { try { window[n].getItem('x'); } catch (e) { try { Object.defineProperty(window, n, { value: mem(), configurable: true }); } catch (e2) {} } });
    window.alert = function (m) { send({ t: 'log', m: 'alert: ' + m }); }; window.confirm = function () { return true; }; window.prompt = function () { return ''; };
    function bigCanvas() { var cs = [].slice.call(document.querySelectorAll('canvas')); cs.sort(function (a, b) { return b.width * b.height - a.width * a.height; }); return cs[0] || null; }
    var codes = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, ' ': 32, Space: 32, Enter: 13, KeyW: 87, KeyA: 65, KeyS: 83, KeyD: 68, KeyZ: 90, KeyX: 88 };
    function key(type, k) {
      var code = k === ' ' ? 'Space' : (k.length === 1 ? 'Key' + k.toUpperCase() : k);
      var ev = new KeyboardEvent(type, { key: k, code: code, keyCode: codes[code] || codes[k] || 0, which: codes[code] || 0, bubbles: true, cancelable: true });
      try { Object.defineProperty(ev, 'keyCode', { get: function () { return codes[code] || codes[k] || 0; } }); } catch (e) {}
      (document.activeElement || document.body || document).dispatchEvent(ev);
    }
    function tap(x, y) {
      var el = document.elementFromPoint(x, y) || bigCanvas() || document.body; if (!el) return;
      var o = { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 };
      try { el.dispatchEvent(new PointerEvent('pointerdown', o)); } catch (e) {}
      el.dispatchEvent(new MouseEvent('mousedown', o));
      setTimeout(function () { try { el.dispatchEvent(new PointerEvent('pointerup', o)); } catch (e) {} el.dispatchEvent(new MouseEvent('mouseup', o)); el.dispatchEvent(new MouseEvent('click', o)); }, 60);
    }
    window.addEventListener('message', function (e) {
      var d = e.data || {}; if (!d.__gsq) return;
      if (d.q === 'shot') {
        var c = bigCanvas(), url = null;
        try { if (c) url = c.toDataURL('image/jpeg', 0.72); } catch (x) {}
        send({ t: 'shot', id: d.id, url: url, frames: frames, canvas: !!c, w: c ? c.width : 0, h: c ? c.height : 0, text: ((document.body && document.body.innerText) || '').slice(0, 300) });
      } else if (d.q === 'down') key('keydown', d.k);
      else if (d.q === 'up') key('keyup', d.k);
      else if (d.q === 'tap') tap(d.x == null ? innerWidth / 2 : d.x * innerWidth, d.y == null ? innerHeight / 2 : d.y * innerHeight);
      else if (d.q === 'ping') send({ t: 'pong', id: d.id, frames: frames });
    });
  }.toString() + ')();';

  function buildDoc(code, assets, harness) {
    var pre = '<script>' + (harness === false ? '' : HARNESS) + '\nwindow.ASSETS=' + JSON.stringify(assets || {}).replace(/</g, '\\u003c') + ';<\/script>';
    var html = String(code || '');
    if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, function (m) { return m + pre; });
    if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, function (m) { return m + '<head>' + pre + '</head>'; });
    return '<!doctype html><html><head>' + pre + '</head><body>' + html + '</body></html>';
  }

  /* Parse a chunk of an OpenAI-style SSE stream. Returns {buf, deltas[], done}. */
  function parseSSE(buf, chunk) {
    buf += chunk; var out = [], done = false, lines = buf.split(/\r?\n/); buf = lines.pop();
    lines.forEach(function (ln) {
      ln = ln.trim(); if (ln.indexOf('data:') !== 0) return;
      var data = ln.slice(5).trim(); if (data === '[DONE]') { done = true; return; }
      try { var j = JSON.parse(data), ch = j.choices && j.choices[0]; var d = ch && ch.delta && ch.delta.content; if (typeof d === 'string' && d) out.push(d); else if (Array.isArray(d)) out.push(d.map(function (p) { return p.text || ''; }).join('')); } catch (e) {}
    });
    return { buf: buf, deltas: out, done: done };
  }

  /* Flood-fill near-white (or near-corner-colour) background from the edges to transparent. data: RGBA Uint8ClampedArray. */
  function cutBackground(data, w, h, tol) {
    tol = tol || 38;
    var corners = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].map(function (p) { var i = (p[1] * w + p[0]) * 4; return [data[i], data[i + 1], data[i + 2]]; });
    var bg = corners.reduce(function (a, c) { return [a[0] + c[0] / 4, a[1] + c[1] / 4, a[2] + c[2] / 4]; }, [0, 0, 0]);
    function near(i) { var dr = data[i] - bg[0], dg = data[i + 1] - bg[1], db = data[i + 2] - bg[2]; return dr * dr + dg * dg + db * db < tol * tol * 3; }
    var seen = new Uint8Array(w * h), stack = [], x, y, cleared = 0;
    for (x = 0; x < w; x++) { stack.push(x, 0, x, h - 1); }
    for (y = 0; y < h; y++) { stack.push(0, y, w - 1, y); }
    while (stack.length) {
      y = stack.pop(); x = stack.pop();
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      var p = y * w + x; if (seen[p]) continue; seen[p] = 1;
      var i = p * 4; if (!near(i)) continue;
      data[i + 3] = 0; cleared++;
      stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
    }
    // soften the edge: semi-transparent for pixels next to cleared ones that are close-ish to bg
    var box = { x0: w, y0: h, x1: -1, y1: -1 };
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { var k = (y * w + x) * 4; if (data[k + 3] > 20) { if (x < box.x0) box.x0 = x; if (y < box.y0) box.y0 = y; if (x > box.x1) box.x1 = x; if (y > box.y1) box.y1 = y; } }
    return { cleared: cleared / (w * h), box: box.x1 >= 0 ? box : null };
  }
  function lumaStd(data) {
    var n = 0, s = 0, s2 = 0;
    for (var i = 0; i < data.length; i += 16) { var l = 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]; s += l; s2 += l * l; n++; }
    var m = s / n; return Math.sqrt(Math.max(0, s2 / n - m * m));
  }
  function stripNoise(t) { return String(t || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '').trim(); }
  function extractJson(text) {
    var t = stripNoise(text), start = t.indexOf('{');
    while (start >= 0) {
      var depth = 0, inStr = false, esc = false;
      for (var i = start; i < t.length; i++) {
        var ch = t[i];
        if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
        if (ch === '"') inStr = true; else if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (!depth) { var s = t.slice(start, i + 1); try { return JSON.parse(s); } catch (e) { try { return JSON.parse(s.replace(/,\s*([}\]])/g, '$1')); } catch (e2) { break; } } } }
      }
      start = t.indexOf('{', start + 1);
    }
    return null;
  }
  function extractContent(json) {
    var m = json && json.choices && json.choices[0] && json.choices[0].message; if (!m) return '';
    var c = m.content;
    if (Array.isArray(c)) c = c.map(function (p) { return typeof p === 'string' ? p : (p && (p.text || p.content)) || ''; }).join('');
    return (c && String(c).trim()) ? String(c) : String(m.reasoning_content || m.reasoning || '');
  }
  function b64url(bytes) { var s = ''; for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64url(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var bin = atob(s), out = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }

  var core = { closeHtml: closeHtml, extractHtml: extractHtml, isComplete: isComplete, buildDoc: buildDoc, parseSSE: parseSSE, cutBackground: cutBackground, lumaStd: lumaStd, extractJson: extractJson, extractContent: extractContent, b64url: b64url, unb64url: unb64url, HARNESS: HARNESS };
  root.GS = { core: core };
  if (typeof module !== 'undefined' && module.exports) module.exports = core;
  if (typeof document === 'undefined') return;

  /* ===== App ===== */
  var GEN = 'https://gen.pollinations.ai', ENTER = 'https://enter.pollinations.ai';
  var KEY_STORE = 'gs_pollen_key', STATE_STORE = 'gs_oauth_state', GALLERY = 'gs_gallery', DRAFT = 'gs_draft';
  var SMALL_MODEL = 'openai/gpt-5.4-nano', IMAGE_MODEL = 'black-forest-labs/flux.1-schnell';
  var ENGINES = [
    ['openai/gpt-6.1-terra', 'Balanced: GPT-6.1 Terra', 0.05],
    ['openai/gpt-6.1-sol', 'Best: GPT-6.1 Sol', 0.12],
    ['x-ai/grok-4.6', 'Grok 4.6', 0.08],
    ['deepseek/deepseek-v4.1-flash', 'Fast & cheap: DeepSeek V4.1 Flash', 0.01]
  ];
  var FALLBACK_CODERS = ['deepseek/deepseek-v4.1-flash', 'openai/gpt-5.4-mini'];
  var PRO_IMAGE_MODEL = 'recraft/recraft-v4.1-flash';
  /* Free quick game: the no-account Classic API (text.pollinations.ai, rate-limited, replies capped near 1,500 tokens). */
  var CLASSIC = 'https://text.pollinations.ai/openai', FREE_STORE = 'gs_free_day';
  var REPO = 'https://github.com/danieljbinns/gamesmith';
  var JAMS = ['Everything is made of cheese', 'Gravity flips every 10 seconds', 'You are the villain', 'Tiny hero, giant world', 'One button only', 'Escape the rising lava',
    'Pets in space', 'The floor is lava', 'Robots that just want a hug', 'Collect the last snowflake', 'Haunted kitchen', 'Speed doubles every level', 'Underwater delivery service',
    'Two worlds, one player', 'Dinosaurs on skateboards', 'Light in the dark', 'Grow bigger with every bite', 'A storm is coming', 'Out of control shopping cart',
    'Bees save the garden', 'Night shift at the museum', 'Pirates in the bathtub', 'Everything bounces', 'Rhythm of the city', 'Garden gnome rebellion', 'Moon base breakfast',
    'Tiny wizard, huge spell', 'Rain of donuts', 'Last train home', 'Ghost who is scared of people'];
  function dayNumber(d) { d = d || new Date(); return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5); }
  function jamTheme(d) { return JAMS[dayNumber(d) % JAMS.length]; }
  var IDEAS = [
    'A dragon who collects tacos while dodging flying broccoli. Faster every 10 tacos.',
    'Flappy-style game where a cat flies a paper plane through skyscrapers',
    'Top-down zombie survival in a supermarket with a water pistol',
    'A frog that tongue-grapples between lily pads to escape a rising flood',
    'Space invaders but the invaders are angry houseplants',
    'Endless runner: a skateboarding grandma jumping over traffic cones',
    'Breakout where the bricks are donuts and the ball is a meatball'
  ];
  var TWEAKS = ['Make it harder over time', 'Add a boss fight', 'Add power-ups', 'Give me 3 lives', 'Add a high-score screen', 'Make it prettier with more particles'];
  var $ = function (id) { return document.getElementById(id); };
  var auth = { key: null, el: null };
  var S = { design: null, assets: {}, code: null, history: [], running: false, title: '', engine: null, thumb: null, id: null };

  /* ---------- auth (Pollinations Pay / BYOP) ---------- */
  function appKey() { var m = document.querySelector('meta[name="pollinations-app-key"]'); var v = m && m.content ? m.content.trim() : ''; return /^pk_[A-Za-z0-9_\-]+$/.test(v) ? v : ''; }
  function redirectUri() { return location.origin + location.pathname; }
  function randomToken() { var b = crypto.getRandomValues(new Uint8Array(24)), s = ''; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function currentKey() { return (auth.el && auth.el.apiKey) || auth.key; }
  function setFallbackKey(k) {
    auth.key = k || null;
    if (k) sessionStorage.setItem(KEY_STORE, k); else sessionStorage.removeItem(KEY_STORE);
    $('fallback-connect').hidden = !!k; $('fallback-disconnect').hidden = !k;
    var st = $('auth-status'); st.hidden = !k; st.textContent = k ? 'Pollen connected' : '';
  }
  function startFragmentConnect() {
    saveDraft();
    var st = randomToken(); sessionStorage.setItem(STATE_STORE, st);
    var p = new URLSearchParams({ redirect_uri: redirectUri(), state: st, models: 'text,image', budget: '5', expiry: '7' });
    if (appKey()) p.set('client_id', appKey());
    location.href = ENTER + '/authorize?' + p;
  }
  function handleFragmentReturn() {
    var h = new URLSearchParams(location.hash.slice(1));
    if (!h.has('api_key') && !h.has('error')) return;
    var expected = sessionStorage.getItem(STATE_STORE); sessionStorage.removeItem(STATE_STORE);
    history.replaceState(null, '', location.pathname + location.search);
    if (h.get('error')) { setMsg('Sign-in was cancelled.', 'err'); return; }
    if (expected && h.get('state') !== expected) return;
    if (/^sk_/.test(h.get('api_key') || '')) setFallbackKey(h.get('api_key'));
  }
  function initAuth() {
    var key = appKey();
    $('fallback-connect').addEventListener('click', startFragmentConnect);
    $('fallback-disconnect').addEventListener('click', function () { setFallbackKey(null); });
    if (key) {
      var el = document.createElement('polli-connect');
      el.setAttribute('app-key', key); el.setAttribute('budget', '5'); el.setAttribute('expiry', '7'); el.setAttribute('models', 'text,image');
      el.addEventListener('change', function () { auth.key = el.apiKey || null; if (auth.key) setMsg(''); });
      el.addEventListener('click', saveDraft, true);
      $('connect-slot').appendChild(el); auth.el = el;
      Promise.race([customElements.whenDefined('polli-connect'), new Promise(function (_, rej) { setTimeout(rej, 10000); })])
        .then(function () { auth.key = el.apiKey || null; })
        .catch(function () { el.remove(); auth.el = null; setFallbackKey(sessionStorage.getItem(KEY_STORE)); });
    } else setFallbackKey(sessionStorage.getItem(KEY_STORE));
    handleFragmentReturn();
  }
  function saveDraft() { try { sessionStorage.setItem(DRAFT, $('idea').value); } catch (e) {} }
  function needKey() {
    var k = currentKey(); if (k) return k;
    saveDraft();
    setMsg('Connect your Pollen first (top right). You approve a small budget on Pollinations and come straight back; your idea is kept.', 'warn');
    showAuthPrompt('Connect your Pollen to forge or edit a game. You approve a small budget on Pollinations and come straight back; your idea is kept.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return null;
  }

  var WELCOME_STORE = 'gs_seen_welcome';
  function openConnect() {
    document.body.classList.add('auth-nudge');
    clearTimeout(openConnect._t); openConnect._t = setTimeout(function () { document.body.classList.remove('auth-nudge'); }, 4000);
    var el = auth.el;
    if (el) {
      var root = el.shadowRoot;
      var btn = root && (root.querySelector('button') || root.querySelector('[role="button"]') || root.querySelector('a'));
      try { (btn || el).click(); } catch (e) {}
      return;
    }
    $('fallback-connect').hidden = false;
    startFragmentConnect();
  }
  function showAuthPrompt(text) {
    var box = $('auth-prompt'); if (!box) return;
    if (text) $('auth-prompt-text').textContent = text;
    box.hidden = false;
    document.body.classList.add('auth-nudge');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function hideAuthPrompt() { var box = $('auth-prompt'); if (box) box.hidden = true; document.body.classList.remove('auth-nudge'); }
  function showDemoBanner(html) { var b = $('demo-banner'); if (!b) return; b.innerHTML = html || ''; b.hidden = !html; }
  function hideWelcome(remember) { var w = $('welcome'); if (w) w.hidden = true; if (remember) try { localStorage.setItem(WELCOME_STORE, '1'); } catch (e) {} }
  function shouldShowWelcome() {
    var q = new URLSearchParams(location.search);
    if (q.get('welcome') === '0' || q.get('demo')) return false;
    if (location.hash.indexOf('api_key') >= 0 || /^#g=/.test(location.hash)) return false;
    if (currentKey() || sessionStorage.getItem(KEY_STORE)) return false;
    try { if (localStorage.getItem(WELCOME_STORE)) return false; } catch (e) {}
    return true;
  }
  function wireWelcome(onDemo) {
    if ($('welcome-demo')) $('welcome-demo').addEventListener('click', function () { hideWelcome(true); onDemo(); });
    if ($('welcome-connect')) $('welcome-connect').addEventListener('click', function () { hideWelcome(true); openConnect(); });
    if ($('welcome-skip')) $('welcome-skip').addEventListener('click', function () { hideWelcome(true); });
    if ($('auth-prompt-go')) $('auth-prompt-go').addEventListener('click', openConnect);
    if ($('auth-prompt-dismiss')) $('auth-prompt-dismiss').addEventListener('click', hideAuthPrompt);
    if (shouldShowWelcome()) $('welcome').hidden = false;
    if (new URLSearchParams(location.search).get('demo')) onDemo();
  }


  /* ---------- helpers ---------- */
  function setMsg(text, kind) { var m = $('msg'); m.textContent = text || ''; m.hidden = !text; m.className = 'msg' + (kind ? ' ' + kind : ''); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function describeError(status, body) {
    var code = body && body.error && (body.error.code || body.error.type), msg = body && body.error && body.error.message;
    if (status === 401) return 'Your Pollen connection expired. Connect again.';
    if (status === 402) return 'Out of Pollen or the key budget is used up. Top up or reconnect with a bigger budget.';
    if (status === 403) return 'This key is not allowed to use that model. Reconnect with text and image ticked.';
    if (status === 429) return 'Rate limited. Wait a few seconds and try again.';
    if (code === 'content_blocked' || status === 422) return 'Blocked by the safety filter. Try a different idea.';
    if (status >= 500) return 'The model provider is busy (' + status + ').';
    return (msg ? String(msg).slice(0, 160) : 'Request failed') + ' (' + status + ')';
  }
  function httpError(status, body) { var e = new Error(describeError(status, body)); e.status = status; return e; }
  function readJsonOrThrow(r) { return r.text().then(function (t) { var j = null; try { j = JSON.parse(t); } catch (e) {} if (!r.ok) throw httpError(r.status, j); return j; }); }
  function post(path, body, key, ms) {
    var ctrl = new AbortController(), t = setTimeout(function () { ctrl.abort(); }, ms || 90000);
    return fetch(GEN + path, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal })
      .catch(function (e) { throw new Error(e && e.name === 'AbortError' ? 'The request timed out.' : 'Network error.'); })
      .finally(function () { clearTimeout(t); });
  }
  function chatJson(messages, maxTokens, model) {
    var key = currentKey(); if (!key) return Promise.reject(new Error('Connect your Pollen first.'));
    function go(minimal) {
      var body = { model: model || SMALL_MODEL, messages: messages, max_tokens: maxTokens || 1200 };
      if (!minimal) { body.response_format = { type: 'json_object' }; body.reasoning_effort = 'low'; }
      return post('/v1/chat/completions', body, key, 90000).then(readJsonOrThrow).then(function (j) {
        var o = extractJson(extractContent(j)); if (!o) throw new Error('The agent replied in an odd format.'); return o;
      }).catch(function (e) { if (!minimal && e.status !== 401 && e.status !== 402) return go(true); throw e; });
    }
    return go(false);
  }
  /* Streamed chat for the coder. onProgress(textSoFar). Falls back to non-streamed JSON if the server doesn't stream. */
  function streamChat(model, messages, maxTokens, onProgress) {
    var key = currentKey(); if (!key) return Promise.reject(new Error('Connect your Pollen first.'));
    var ctrl = new AbortController(), idle, total = setTimeout(function () { ctrl.abort(); }, 300000);
    function bump() { clearTimeout(idle); idle = setTimeout(function () { ctrl.abort(); }, 120000); }
    bump();
    var body = { model: model, messages: messages, max_tokens: maxTokens || 16000, stream: true, reasoning_effort: 'low' };
    return fetch(GEN + '/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal })
      .then(function (r) {
        if (!r.ok) return readJsonOrThrow(r);
        var ct = r.headers.get('content-type') || '';
        if (!/event-stream/.test(ct) || !r.body || !r.body.getReader) return r.text().then(function (t) { var j = null; try { j = JSON.parse(t); } catch (e) {} return j ? extractContent(j) : t; });
        var reader = r.body.getReader(), dec = new TextDecoder(), buf = '', text = '';
        function pump() {
          return reader.read().then(function (res) {
            bump();
            if (res.done) return text;
            var p = parseSSE(buf, dec.decode(res.value, { stream: true })); buf = p.buf;
            if (p.deltas.length) { text += p.deltas.join(''); onProgress && onProgress(text); }
            if (p.done) { try { reader.cancel(); } catch (e) {} return text; }
            return pump();
          });
        }
        return pump();
      })
      .catch(function (e) { if (e && e.name === 'AbortError') throw new Error('The coder went quiet for too long.'); throw e; })
      .finally(function () { clearTimeout(idle); clearTimeout(total); });
  }
  function fetchImage(prompt, w, h, seed, model) {
    var key = currentKey(); if (!key) return Promise.reject(new Error('Connect your Pollen first.'));
    var url = GEN + '/image/' + encodeURIComponent(prompt.slice(0, 600)) + '?model=' + encodeURIComponent(model || IMAGE_MODEL) + '&width=' + w + '&height=' + h + '&seed=' + seed + '&nologo=true';
    var ctrl = new AbortController(), t = setTimeout(function () { ctrl.abort(); }, 90000);
    return fetch(url, { headers: { Authorization: 'Bearer ' + key }, signal: ctrl.signal })
      .then(function (r) { if (!r.ok) return readJsonOrThrow(r); return r.blob(); })
      .then(function (b) { if (!b || !b.size || !/^image\//.test(b.type || 'image/')) throw new Error('No image'); return createImageBitmap(b); })
      .finally(function () { clearTimeout(t); });
  }
  function canEncodeWebp() { try { var c = document.createElement('canvas'); c.width = c.height = 2; return c.toDataURL('image/webp').indexOf('data:image/webp') === 0; } catch (e) { return false; } }
  var WEBP = null;
  function toSprite(bmp, maxSide) {
    var c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    var g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
    var id = g.getImageData(0, 0, c.width, c.height), r = cutBackground(id.data, c.width, c.height, 40);
    g.putImageData(id, 0, 0);
    var b = r.box || { x0: 0, y0: 0, x1: c.width - 1, y1: c.height - 1 };
    var bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1, sc = Math.min(1, maxSide / Math.max(bw, bh));
    var o = document.createElement('canvas'); o.width = Math.max(8, Math.round(bw * sc)); o.height = Math.max(8, Math.round(bh * sc));
    var og = o.getContext('2d'); og.imageSmoothingQuality = 'high'; og.drawImage(c, b.x0, b.y0, bw, bh, 0, 0, o.width, o.height);
    if (WEBP == null) WEBP = canEncodeWebp();
    return o.toDataURL(WEBP ? 'image/webp' : 'image/png', 0.82);
  }
  function toBackground(bmp, w) {
    var o = document.createElement('canvas'); o.width = w; o.height = Math.round(w * bmp.height / bmp.width);
    o.getContext('2d').drawImage(bmp, 0, 0, o.width, o.height);
    if (WEBP == null) WEBP = canEncodeWebp();
    return o.toDataURL(WEBP ? 'image/webp' : 'image/jpeg', 0.6);
  }

  /* ---------- agent log UI ---------- */
  var AGENTS = { designer: ['🎨', 'Designer'], artist: ['🖌️', 'Artist'], coder: ['💻', 'Coder'], tester: ['🧪', 'Playtester'], fixer: ['🔧', 'Fixer'], editor: ['✏️', 'Editor'] };
  function agentCard(role, extra) {
    var a = AGENTS[role], li = document.createElement('li');
    li.className = 'agent run'; li.innerHTML = '<div class="h">' + a[0] + ' ' + a[1] + (extra ? ' <small>' + esc(extra) + '</small>' : '') + '<span class="st">working</span></div><div class="b"></div>';
    $('agents').appendChild(li);
    return {
      el: li,
      say: function (t) { li.querySelector('.b').textContent = t; },
      html: function (h) { li.querySelector('.b').innerHTML = h; },
      done: function (st, cls) { li.className = 'agent ' + (cls || 'ok'); li.querySelector('.st').textContent = st || 'done'; },
      thumbs: function (urls) { var d = document.createElement('div'); d.className = 'thumbs'; urls.forEach(function (u) { var im = new Image(); im.src = u; im.alt = ''; d.appendChild(im); }); li.appendChild(d); }
    };
  }
  function overlay(text, peek) { var o = $('overlay'); if (text == null) { o.hidden = true; return; } o.hidden = false; o.classList.toggle('peek', !!peek); $('overlay-text').textContent = text; }

  /* ---------- prompts ---------- */
  var RULES = 'You are an expert HTML5 game developer. Write ONE complete, self-contained HTML file (<!DOCTYPE html> to </html>).\n' +
    'Hard rules:\n' +
    '- Vanilla JavaScript and one <canvas>. No external scripts, fonts, images, modules or network requests.\n' +
    '- The canvas fills the window and resizes with it (handle devicePixelRatio). body {margin:0; overflow:hidden; touch-action:none}.\n' +
    '- Three states: TITLE (game name, one-line goal, controls, "Press Space or tap to start"), PLAYING, GAME OVER (score, best score this session, "Press Space or tap to play again"). Start on Space, Enter, click or tap.\n' +
    '- Controls: arrow keys AND WASD, Space for the main action, AND touch: on touch screens draw big translucent on-screen buttons or use tap/drag so it is fully playable on a phone. Use pointer events. Call preventDefault on game keys.\n' +
    '- requestAnimationFrame loop with delta time (clamp dt to 0.05 s). A fair start that ramps up. A HUD with score (and lives or level if used).\n' +
    '- Sound: small WebAudio oscillator effects (collect, hit, jump/shoot, game over), the AudioContext created or resumed on the first input. No audio files.\n' +
    '- Juice: particles, screen shake on hits, squash/bob animations, a colourful look.\n' +
    '- Never use localStorage, sessionStorage, alert, confirm, prompt or fetch. Do not swallow errors with empty try/catch.\n' +
    '- Keep it under about 700 lines. Family-friendly content only.\n' +
    'Reply with only the HTML file inside one ```html code block.';
  function assetRules(assets) {
    var keys = Object.keys(assets || {});
    if (!keys.length) return 'Art: draw everything yourself with canvas shapes, gradients and particles (no images).';
    return 'Art: window.ASSETS is defined before your code and holds image data URLs for: ' + keys.map(function (k) { return k + (S.design && S.design.sprites && S.design.sprites[k] ? ' (' + S.design.sprites[k] + ')' : (k === 'background' ? ' (full scene backdrop, 16:9)' : '')); }).join('; ') +
      '. Sprites have transparent backgrounds and are about 96 px on the long side. Load each once with new Image() and draw it at a sensible game size keeping its aspect ratio (flip horizontally for direction if useful). ' +
      'Draw the background scaled to cover the canvas (a slow parallax scroll is nice). If an image has not loaded, draw a colourful shape instead so the game always works. Keep hitboxes a bit smaller than the sprites.';
  }
  function designText(d) {
    return 'Title: ' + d.title + '\nPitch: ' + d.pitch + '\nGenre: ' + (d.genre || '') + ' (' + (d.view || '') + ' view)\nControls: keyboard ' + ((d.controls && d.controls.keyboard) || '') + '; touch ' + ((d.controls && d.controls.touch) || '') +
      '\nGoal: ' + (d.goal || '') + '\nLose: ' + (d.lose || '') + '\nMechanics:\n- ' + (d.mechanics || []).join('\n- ') + '\nPalette: ' + (d.palette || []).join(', ') + '\nSound effects: ' + (d.sfx || []).join(', ');
  }

  /* ---------- pipeline ---------- */
  function design(idea) {
    var card = agentCard('designer', SMALL_MODEL.split('/')[1]);
    card.say('Reading your idea…');
    return chatJson([{ role: 'system', content: 'You are the lead designer at Gamesmith. Turn the player\'s idea into a small, fun browser game buildable in one HTML file. Keep their exact characters, theme and twist, fill gaps with good game-design sense, and keep it family-friendly. ' +
      'Reply with JSON only: {"title": "2-5 words", "pitch": "one exciting sentence", "genre": "e.g. endless runner", "view": "side, top-down or fixed screen", "controls": {"keyboard": "...", "touch": "..."}, "goal": "...", "lose": "...", ' +
      '"mechanics": ["4-6 concrete rules including how difficulty ramps"], "palette": ["4 hex colours"], "sprites": {"player": "visual description", "enemy": "visual description", "item": "visual description of the pickup or goal"}, "background": "visual description of the scene", "sfx": ["3-5 sound effects"]}' },
      { role: 'user', content: 'Idea: ' + idea }], 1200)
      .then(function (d) {
        d.title = String(d.title || 'My Game').slice(0, 48); d.pitch = String(d.pitch || idea).slice(0, 240);
        d.sprites = d.sprites && typeof d.sprites === 'object' ? d.sprites : {}; d.mechanics = Array.isArray(d.mechanics) ? d.mechanics.slice(0, 8).map(String) : [];
        card.html('<b>' + esc(d.title) + '</b>: ' + esc(d.pitch) + '<br><small>' + esc((d.controls && d.controls.keyboard) || '') + '</small>');
        card.done('done'); return d;
      })
      .catch(function (e) { card.say(e.message); card.done('failed', 'bad'); throw e; });
  }
  function paint(d) {
    var pro = $('pro-art') && $('pro-art').checked;
    var card = agentCard('artist', pro ? 'recraft-v4.1-flash (pro)' : 'flux.1-schnell');
    card.say('Painting the player, enemy, pickup and background…');
    function img(p, w, h, sd) {
      if (!pro) return fetchImage(p, w, h, sd);
      return fetchImage(p, w, h, sd, PRO_IMAGE_MODEL).catch(function (e) {
        if (e.status === 401) throw e;
        card.say('Pro art needs paid Pollen; using standard art instead.');
        return fetchImage(p, w, h, sd);
      });
    }
    var style = 'cheerful cartoon style, palette ' + (d.palette || []).slice(0, 4).join(' ');
    var seed = Math.floor(Math.random() * 1e6);
    var jobs = ['player', 'enemy', 'item'].filter(function (k) { return d.sprites[k]; }).map(function (k, i) {
      var p = String(d.sprites[k]).slice(0, 220) + ', single 2D video game sprite, centered, full body, bold clean outline, flat vivid colours, ' + style + ', isolated on a plain pure white background, no text, no shadow, no border';
      return img(p, 512, 512, seed + i).then(function (bmp) { return [k, toSprite(bmp, 96)]; }).catch(function (e) { if (e.status === 401 || e.status === 402) throw e; return null; });
    });
    if (d.background) jobs.push(img(String(d.background).slice(0, 260) + ', 2D video game background, ' + (d.view || 'side') + ' view, wide scene, soft colours, no characters, no text, ' + style, 1024, 576, seed + 7)
      .then(function (bmp) { return ['background', toBackground(bmp, 480)]; }).catch(function (e) { if (e.status === 401 || e.status === 402) throw e; return null; }));
    return Promise.all(jobs).then(function (res) {
      var assets = {}; res.forEach(function (r) { if (r) assets[r[0]] = r[1]; });
      var n = Object.keys(assets).length;
      card.say(n ? n + ' pieces of art ready' + (n < jobs.length ? ' (' + (jobs.length - n) + ' failed; the coder will draw those)' : '') : 'No art came back; the coder will draw everything.');
      card.thumbs(Object.keys(assets).map(function (k) { return assets[k]; }));
      card.done(n ? 'done' : 'skipped', n ? 'ok' : 'skip');
      return assets;
    }).catch(function (e) { card.say(e.message); card.done('failed', 'bad'); throw e; });
  }
  function runCoder(role, messages, label) {
    if (S.free) return classicCoder(role, messages);
    var models = [S.engine].concat(FALLBACK_CODERS.filter(function (m) { return m !== S.engine; }));
    var card = agentCard(role, S.engine.split('/')[1]), t0 = performance.now();
    var tick = setInterval(function () { if (!card._got) card.say('Thinking… ' + Math.round((performance.now() - t0) / 1000) + ' s'); }, 1000);
    function attempt(i, retryShort) {
      var model = models[i];
      return streamChat(model, messages, 16000, function (txt) {
        card._got = true; var lines = txt.split('\n').length;
        card.say('Writing code… ' + lines + ' lines · ' + Math.round((performance.now() - t0) / 1000) + ' s');
        overlay((AGENTS[role][0]) + ' ' + AGENTS[role][1] + ' is writing your game… ' + lines + ' lines');
      }).then(function (txt) {
        var html = extractHtml(txt);
        if (!html) throw Object.assign(new Error('The coder did not return an HTML file.'), { status: 0 });
        if (!isComplete(html) && !retryShort) {
          card.say('The file was cut off, asking for a tighter version…');
          messages = messages.concat([{ role: 'assistant', content: txt.slice(0, 2000) + '\n…' }, { role: 'user', content: 'Your file was cut off. Rewrite the COMPLETE file, more compact (under 500 lines), in one ```html block.' }]);
          return attempt(i, true);
        }
        card.say(html.split('\n').length + ' lines of game code' + (model !== S.engine ? ' (via ' + model.split('/')[1] + ')' : '') + ' · ' + Math.round((performance.now() - t0) / 1000) + ' s');
        card.done('done'); return html;
      }).catch(function (e) {
        if (e.status === 401 || e.status === 402 || i >= models.length - 1) throw e;
        card.say(model.split('/')[1] + ' failed (' + e.message + '). Trying ' + models[i + 1].split('/')[1] + '…');
        return attempt(i + 1, retryShort);
      });
    }
    return attempt(0, false).catch(function (e) { card.say(e.message); card.done('failed', 'bad'); throw e; }).finally(function () { clearInterval(tick); });
  }

  /* ---------- sandbox + playtest ---------- */
  var live = { win: null, errors: [], waits: {} }, seq = 0;
  window.addEventListener('message', function (e) {
    var d = e.data; if (!d || !d.__gs || e.source !== live.win) return;
    if (d.t === 'err') { if (live.errors.indexOf(d.m) < 0 && live.errors.length < 12) live.errors.push(d.m); }
    else if ((d.t === 'shot' || d.t === 'pong') && live.waits[d.id]) { live.waits[d.id](d); delete live.waits[d.id]; }
  });
  function mount(frame, code, assets) {
    return new Promise(function (res) {
      live.errors = []; var done = false;
      frame.onload = function () { if (!done) { done = true; live.win = frame.contentWindow; res(); } };
      live.win = null; frame.srcdoc = buildDoc(code, assets);
      setTimeout(function () { if (!done) { done = true; live.win = frame.contentWindow; res(); } }, 6000);
    });
  }
  function ask(q, extra, ms) {
    var id = ++seq, msg = Object.assign({ __gsq: 1, q: q, id: id }, extra || {});
    return new Promise(function (res) {
      live.waits[id] = res; try { live.win.postMessage(msg, '*'); } catch (e) {}
      setTimeout(function () { if (live.waits[id]) { delete live.waits[id]; res(null); } }, ms || 2500);
    });
  }
  function send(q, extra) { try { live.win.postMessage(Object.assign({ __gsq: 1, q: q }, extra || {}), '*'); } catch (e) {} }
  function blankCheck(url) {
    return new Promise(function (res) {
      if (!url) return res(null);
      var im = new Image(); im.onload = function () { var c = document.createElement('canvas'); c.width = 64; c.height = 40; var g = c.getContext('2d'); g.drawImage(im, 0, 0, 64, 40); res(lumaStd(g.getImageData(0, 0, 64, 40).data)); };
      im.onerror = function () { res(null); }; im.src = url;
    });
  }
  function playtest(code, round) {
    var card = agentCard('tester', round ? 'round ' + (round + 1) : '');
    card.say('Booting the game in a sandbox…'); overlay('🧪 Playtester is booting the game…', true);
    var frame = $('frame'), r = { findings: [], errors: [], shot: null, vision: null };
    return mount(frame, code, S.assets).then(function () { return sleep(1300); })
      .then(function () { return ask('shot'); })
      .then(function (a) {
        r.title = a; card.say('Pressing start and playing for a few seconds…'); overlay('🧪 Playtester is playing…', true);
        send('tap'); send('down', { k: 'Enter' }); send('up', { k: 'Enter' }); send('down', { k: ' ' }); send('up', { k: ' ' });
        var keys = ['ArrowRight', ' ', 'ArrowUp', 'ArrowLeft', 'd', ' ', 'ArrowDown', 'ArrowRight'], p = Promise.resolve();
        keys.forEach(function (k, i) { p = p.then(function () { send('down', { k: k }); if (i % 3 === 1) send('tap', { x: 0.5 + (i % 2 ? 0.2 : -0.2), y: 0.6 }); return sleep(330); }).then(function () { send('up', { k: k }); return sleep(40); }); });
        return p;
      })
      .then(function () { return ask('shot'); })
      .then(function (b) {
        r.shot = b; r.errors = live.errors.slice();
        if (r.errors.length) r.findings.push('Runtime errors: ' + r.errors.slice(0, 6).join(' | '));
        if (!b) r.findings.push('The page did not respond to the test harness (the script may have crashed before running).');
        else {
          if (!b.canvas) r.findings.push('No <canvas> element was found.');
          if (b.frames < 20) r.findings.push('The game loop is not running: requestAnimationFrame ran only ' + b.frames + ' times in 4 seconds.');
        }
        return blankCheck(b && b.url).then(function (sd) {
          if (sd != null && sd < 3) r.findings.push('The canvas is blank (a single flat colour) after starting and pressing keys.');
          if (r.findings.length || !b || !b.url || S.free || !currentKey()) return r;
          card.say('No crashes. Showing a screenshot to the vision checker…');
          return chatJson([{ role: 'system', content: 'You are a strict QA playtester for small HTML5 games. You see a screenshot taken about 3 seconds after a bot pressed Start and some keys. Judge only what is visible. Reply with JSON only: {"plays": true or false, "looks_like": "what you see in one sentence", "issues": ["only clear visible problems, e.g. nothing on screen, stuck on title screen, sprites missing, text overlapping or unreadable, HUD missing"]}' },
            { role: 'user', content: [{ type: 'text', text: 'Intended game:\n' + designText(S.design || { title: S.title }) + '\nThe title screen text was: ' + ((r.title && r.title.text) || '(canvas only)') }, { type: 'image_url', image_url: { url: b.url } }] }], 500)
            .then(function (v) { r.vision = v; if (v && v.plays === false && Array.isArray(v.issues) && v.issues.length) r.findings.push('Visual check: ' + v.issues.slice(0, 4).join('; ')); return r; })
            .catch(function () { return r; });
        });
      })
      .then(function (r2) {
        if (r2.shot && r2.shot.url) { card.thumbs([r2.shot.url]); S.thumb = r2.shot.url; }
        if (r2.findings.length) { card.say(r2.findings.join('\n')); card.done('found bugs', 'bad'); }
        else { card.say((r2.vision && r2.vision.looks_like ? '“' + r2.vision.looks_like + '”\n' : '') + (S.free ? '(Free run: crash and frame checks only, no vision check.) ' : '') + 'No errors, the loop runs at ' + Math.round((r2.shot.frames || 0) / 4) + '+ fps and the screen is alive.'); card.done('passed'); }
        return r2;
      });
  }
  function testAndFix(code, rounds) {
    if (!$('autotest').checked) return Promise.resolve(code);
    var round = 0;
    function loop(c) {
      return playtest(c, round).then(function (r) {
        if (!r.findings.length || round >= rounds) return c;
        var visualOnly = !r.errors.length && r.findings.every(function (f) { return /^Visual check/.test(f); });
        if (visualOnly && round >= 1) return c;
        round++;
        return runCoder('fixer', [{ role: 'system', content: S.free ? FREE_RULES : RULES + '\n' + assetRules(S.assets) + proRules() },
          { role: 'user', content: 'Here is the game file:\n```html\n' + c + '\n```\nPlaytest report:\n- ' + r.findings.join('\n- ') + '\n\nFix every problem without changing the design. Reply with the complete fixed HTML file in one ```html block.' }])
          .then(loop);
      });
    }
    return loop(code);
  }

  /* ---------- build + edit ---------- */
  function setBusy(on) {
    S.running = on;
    ['build', 'tweak-go', 'undo', 'g-restart', 'g-full', 'g-code', 'g-dl', 'g-share'].forEach(function (id) { $(id).disabled = on || (id !== 'build' && !S.code) || (id === 'undo' && !S.history.length); });
    $('build').classList.toggle('busy', on);
  }
  function showGame(code) {
    S.code = code; overlay(null);
    $('g-title').textContent = S.title || 'Your game';
    $('g-pitch').textContent = (S.design && S.design.pitch ? S.design.pitch + ' ' : '') + 'Click the game, then play. ' + ((S.design && S.design.controls && S.design.controls.keyboard) ? 'Controls: ' + S.design.controls.keyboard + '.' : '');
    $('code').textContent = code; $('share-box').hidden = true;
    return mount($('frame'), code, S.assets).then(function () { $('frame').focus(); });
  }
  function build() {
    if (S.running) return;
    var idea = $('idea').value.trim();
    if (idea.length < 8) { setMsg('Describe your game in a sentence or two first.', 'warn'); $('idea').focus(); return; }
    if (!currentKey()) {
      if (freeAvailable()) return freeBuild(idea);
      if (!needKey()) return;
    }
    S.free = false;
    setMsg(''); sessionStorage.removeItem(DRAFT);
    S.engine = $('engine').value; S.history = []; S.assets = {}; S.code = null; S.design = null; S.thumb = null; S.id = 'g' + Date.now(); S.idea = idea;
    $('work').hidden = false; $('agents').innerHTML = ''; $('code').hidden = true;
    $('frame').srcdoc = '<body style="background:#0b0816"></body>'; overlay('🎨 Designing your game…');
    $('work').scrollIntoView({ behavior: 'smooth', block: 'start' });
    setBusy(true);
    var t0 = performance.now();
    design(idea).then(function (d) {
      S.design = d; S.title = d.title; $('g-title').textContent = d.title;
      if (!$('art').checked) { var c = agentCard('artist'); c.say('Art is off: the coder draws everything.'); c.done('skipped', 'skip'); return {}; }
      overlay('🖌️ Painting sprites…');
      return paint(d);
    }).then(function (assets) {
      S.assets = assets;
      overlay('💻 Writing your game…');
      return runCoder('coder', [{ role: 'system', content: RULES + '\n' + assetRules(assets) + proRules() }, { role: 'user', content: 'The player asked for: "' + idea + '"\n\nGame design:\n' + designText(S.design) + '\n\nBuild it now.' }]);
    }).then(function (code) { return testAndFix(code, $('pro-polish') && $('pro-polish').checked ? 3 : 2); })
      .then(function (code) { return showGame(code).then(function () { saveToGallery(); setMsg('Your game is ready in ' + Math.round((performance.now() - t0) / 1000) + ' s. Click it and play, ask for changes, or share it.', 'ok'); }); })
      .catch(function (e) { overlay(null); setMsg('The forge stopped: ' + e.message, 'err'); if (S.code) showGame(S.code); })
      .finally(function () { setBusy(false); });
  }
  function tweak(text) {
    text = (text || $('tweak').value).trim();
    if (!text || !S.code || S.running) return;
    if (!needKey()) return;
    S.free = false;
    S.engine = $('engine').value; setMsg(''); setBusy(true);
    var before = S.code;
    overlay('✏️ Applying: ' + text);
    runCoder('editor', [{ role: 'system', content: RULES + '\n' + assetRules(S.assets) + proRules() }, { role: 'user', content: 'Here is the current game file:\n```html\n' + S.code + '\n```\nChange request from the player: "' + text + '"\nApply it, keep everything else working, and reply with the complete updated HTML file in one ```html block.' }])
      .then(function (code) { return testAndFix(code, 1); })
      .then(function (code) { S.history.push(before); $('tweak').value = ''; return showGame(code).then(function () { saveToGallery(); setMsg('Change applied. Not what you wanted? Press ↶ to undo.', 'ok'); }); })
      .catch(function (e) { setMsg('Could not apply that change: ' + e.message, 'err'); showGame(before); })
      .finally(function () { setBusy(false); });
  }
  function undo() { if (!S.history.length || S.running) return; showGame(S.history.pop()).then(saveToGallery); setBusy(false); }

  /* ---------- share, download, gallery ---------- */
  function compress(str) {
    if (!window.CompressionStream) return Promise.resolve('u' + b64url(new TextEncoder().encode(str)));
    var cs = new Blob([str]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Response(cs).arrayBuffer().then(function (buf) { return 'z' + b64url(new Uint8Array(buf)); });
  }
  function decompress(s) {
    var kind = s[0], bytes = unb64url(s.slice(1));
    if (kind === 'u') return Promise.resolve(new TextDecoder().decode(bytes));
    var ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(ds).text();
  }
  function share() {
    if (!S.code) return;
    compress(JSON.stringify({ v: 1, t: S.title, p: S.design && S.design.pitch, c: S.code, a: S.assets })).then(function (z) {
      var url = location.origin + location.pathname + '#g=' + z;
      $('share-url').value = url; $('share-box').hidden = false;
      $('share-size').textContent = '(' + Math.round(url.length / 1024) + ' KB link' + (url.length > 60000 ? '; long because the sprites are inside. Turn art off for shorter links.' : '') + ')';
      copyText(url);
    });
  }
  function copyText(t) {
    var ok = function () { setMsg('Share link copied. Paste it anywhere; the game opens and plays without an account.', 'ok'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, fallback); else fallback();
    function fallback() { var i = $('share-url'); i.focus(); i.select(); try { document.execCommand('copy'); ok(); } catch (e) {} }
  }
  function slug(s) { return String(s || 'game').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'game'; }
  function download() {
    if (!S.code) return;
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buildDoc(S.code, S.assets, false)], { type: 'text/html' }));
    a.download = slug(S.title) + '.html'; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function loadGallery() { try { return JSON.parse(localStorage.getItem(GALLERY) || '[]') || []; } catch (e) { return []; } }
  function saveToGallery() {
    if (!S.code) return;
    var list = loadGallery().filter(function (g) { return g.id !== S.id; });
    list.unshift({ id: S.id, t: S.title, idea: S.idea || '', design: S.design, c: S.code, a: S.assets, th: S.thumb, ts: Date.now() });
    list = list.slice(0, 10);
    while (list.length) { try { localStorage.setItem(GALLERY, JSON.stringify(list)); break; } catch (e) { list.pop(); } }
    renderGallery();
  }
  function renderGallery() {
    var list = loadGallery(); $('gallery-card').hidden = !list.length;
    $('gallery').innerHTML = list.map(function (g) {
      return '<div class="gitem" data-id="' + esc(g.id) + '" tabindex="0" role="button">' + (g.th ? '<img alt="" src="' + esc(g.th) + '">' : '<img alt="">') + '<b>' + esc(g.t) + '</b><small>' + esc(new Date(g.ts).toLocaleString()) + '</small><button type="button" class="btn ghost small x" data-del="' + esc(g.id) + '">Delete</button></div>';
    }).join('');
  }
  function openSaved(id) {
    var g = loadGallery().filter(function (x) { return x.id === id; })[0]; if (!g || S.running) return;
    S.id = g.id; S.title = g.t; S.idea = g.idea; S.design = g.design || { title: g.t }; S.assets = g.a || {}; S.thumb = g.th; S.history = [];
    $('work').hidden = false; $('agents').innerHTML = ''; var c = agentCard('designer'); c.html('Loaded <b>' + esc(g.t) + '</b> from your gallery.'); c.done('loaded');
    if (g.idea) $('idea').value = g.idea;
    showGame(g.c); setBusy(false); $('work').scrollIntoView({ behavior: 'smooth' });
  }

  /* ---------- shared-game viewer ---------- */
  function openViewer(z) {
    $('builder').hidden = true; $('viewer').hidden = false;
    decompress(z).then(function (txt) {
      var g = JSON.parse(txt); if (!g || !g.c) throw new Error('empty');
      document.title = g.t + ' · made with Gamesmith'; $('v-title').textContent = g.t;
      live.win = null; $('v-frame').srcdoc = buildDoc(g.c, g.a || {});
      $('v-frame').onload = function () { live.win = $('v-frame').contentWindow; $('v-frame').focus(); };
      if (g.p) $('v-pitch').textContent = g.p + ' Click the game, then play.';
      wireViewer(txt);
    }).catch(function () { $('v-title').textContent = 'This game link is broken or incomplete'; });
  }
  function loadRemix() {
    var txt = sessionStorage.getItem('gs_remix'); if (!txt) return; sessionStorage.removeItem('gs_remix');
    try {
      var g = JSON.parse(txt);
      S.id = 'g' + Date.now(); S.title = g.t + ' (remix)'; S.design = { title: S.title, pitch: g.p || '' }; S.assets = g.a || {}; S.history = []; S.idea = '';
      $('work').hidden = false; var c = agentCard('designer'); c.html('Remixing <b>' + esc(g.t) + '</b>. Ask for any change below.'); c.done('loaded');
      showGame(g.c); setBusy(false);
    } catch (e) {}
  }

  /* ---------- Pro forge options (paid through the player's own Pollen) ---------- */
  function proRules() {
    var r = '';
    if ($('pro-music') && $('pro-music').checked) r += '\n- PRO: add a looping chiptune soundtrack made with WebAudio oscillators (a catchy 8-16 bar melody plus bass), started on the first input, with M to mute and a small speaker icon you can tap.';
    if ($('pro-levels') && $('pro-levels').checked) r += '\n- PRO: three levels that look and play differently, a "Level N" banner between them, and a final boss with a health bar on level 3, then a victory screen.';
    return r;
  }
  function proExtra() {
    var c = 0;
    if ($('pro-art') && $('pro-art').checked) c += 0.03;
    if ($('pro-music') && $('pro-music').checked) c += 0.01;
    if ($('pro-levels') && $('pro-levels').checked) c += 0.02;
    if ($('pro-polish') && $('pro-polish').checked) c += 0.02;
    return c;
  }

  /* ---------- free quick game (Classic API, no account) ---------- */
  var FREE_RULES = 'You are an expert HTML5 game developer. Write ONE complete self-contained HTML file (<!DOCTYPE html> to </html>) for a small fun canvas game. ' +
    'Very compact minified-style code, no comments, at most 3500 characters total. Vanilla JS, one full-window canvas. Declare and initialise every array and object at the top so the title screen can draw. ' +
    'TITLE screen (name, goal, controls, "Space or tap to start"), PLAYING, GAME OVER (score, "Space or tap to play again"). Arrow keys/WASD and Space; touch via pointer events so it works on phones. ' +
    'requestAnimationFrame with clamped dt, difficulty ramps up, score HUD. Colourful shapes and a few particles. Tiny WebAudio beeps on first input. ' +
    'Never use localStorage, alert, fetch or external files. Family friendly. Reply with only one ```html block.';
  function freeAvailable() { try { return localStorage.getItem(FREE_STORE) !== String(dayNumber()); } catch (e) { return true; } }
  function markFreeUsed() { try { localStorage.setItem(FREE_STORE, String(dayNumber())); } catch (e) {} }
  function classicCall(messages) {
    var ctrl = new AbortController(), t = setTimeout(function () { ctrl.abort(); }, 120000);
    return fetch(CLASSIC, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'openai', messages: messages, referrer: 'gamesmith' }), signal: ctrl.signal })
      .catch(function (e) { throw new Error(e && e.name === 'AbortError' ? 'The free model timed out.' : 'Network error reaching the free model.'); })
      .then(function (r) {
        if (r.status === 429) throw Object.assign(new Error('The free model is busy (rate limited). Wait a minute, or connect Pollen for the full forge.'), { status: 429 });
        return readJsonOrThrow(r);
      })
      .then(function (j) { return extractContent(j); })
      .finally(function () { clearTimeout(t); });
  }
  /* Classic replies stop near 1,500 tokens, so ask it to continue until </html> (up to 3 more calls). */
  function classicCoder(role, messages) {
    var card = agentCard(role, 'free Classic model'), t0 = performance.now(), tries = 0;
    card.say('Writing a compact game…'); overlay(AGENTS[role][0] + ' ' + AGENTS[role][1] + ' is writing your game (free model)…');
    function go(text) {
      tries++;
      var msgs = !text ? messages : messages.concat([{ role: 'assistant', content: '```html\n' + text }, { role: 'user', content: 'You were cut off. Continue EXACTLY from the last character, no repetition, no code fence, until </html>.' }]);
      return classicCall(msgs).then(function (more) {
        var all = text ? closeHtml(text, more) : closeHtml('', more);
        card.say('Writing code… ' + all.length + ' characters · ' + Math.round((performance.now() - t0) / 1000) + ' s');
        if (!/<\/html>\s*$/i.test(all.trim()) && tries < 4) return go(all.trim());
        var html = extractHtml('```html\n' + all + '\n```') || extractHtml(all);
        if (!html) throw new Error('The free model did not return a game. Try again, or connect Pollen for the full forge.');
        card.say(html.split('\n').length + ' lines (' + html.length + ' characters) · ' + Math.round((performance.now() - t0) / 1000) + ' s'); card.done('done');
        return html;
      });
    }
    return go('').catch(function (e) { card.say(e.message); card.done('failed', 'bad'); throw e; });
  }
  function freeBuild(idea) {
    setMsg(''); hideAuthPrompt(); sessionStorage.removeItem(DRAFT);
    S.free = true; S.engine = $('engine').value; S.history = []; S.assets = {}; S.code = null; S.thumb = null; S.id = 'g' + Date.now(); S.idea = idea;
    S.design = { title: 'Quick game', pitch: idea.slice(0, 200) }; S.title = 'Your free quick game';
    $('work').hidden = false; $('agents').innerHTML = ''; $('code').hidden = true; $('g-title').textContent = S.title;
    $('frame').srcdoc = '<body style="background:#0b0816"></body>';
    var d = agentCard('designer'); d.say('Free quick game: one compact game straight from your idea. Connect Pollen for the full design, AI sprites and a vision playtest.'); d.done('skipped', 'skip');
    var a = agentCard('artist'); a.say('No AI art in the free run; the game is drawn with shapes.'); a.done('skipped', 'skip');
    $('work').scrollIntoView({ behavior: 'smooth', block: 'start' });
    setBusy(true); var t0 = performance.now();
    return classicCoder('coder', [{ role: 'system', content: FREE_RULES }, { role: 'user', content: idea.slice(0, 600) }])
      .then(function (code) {
        var m = /<title>([^<]{2,60})<\/title>/i.exec(code) || /(?:title|name|TITLE|NAME)\s*[=:]\s*['"`]([A-Z][^'"`]{2,40})['"`]/.exec(code) || /fillText\(\s*['"`]([A-Z][A-Za-z' !-]{2,32})['"`]/.exec(code);
        S.title = m ? m[1].trim() : idea.replace(/^Game jam theme: [^.]*\.\s*/, '').split(/\s+/).slice(0, 4).join(' ').replace(/[.,;:!?]+$/, '').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
        S.design.title = S.title; $('g-title').textContent = S.title;
        markFreeUsed();
        return testAndFix(code, 1);
      })
      .then(function (code) { return showGame(code).then(function () { saveToGallery(); setMsg('Your free quick game is ready in ' + Math.round((performance.now() - t0) / 1000) + ' s. Click it and play, or share it.', 'ok'); updateFreeNote(); upsell(); }); })
      .catch(function (e) { overlay(null); setMsg('The free forge stopped: ' + e.message, 'err'); if (S.code) showGame(S.code); })
      .finally(function () { setBusy(false); });
  }
  function upsell() {
    showDemoBanner('That was the free quick forge. <b>Connect Pollen</b> for the full crew: AI-painted sprites, smarter engines, a vision playtest, edits in plain words and Pro options like a soundtrack and boss levels. <button type="button" class="btn small" id="upsell-connect">Connect Pollen</button>');
    var b = $('upsell-connect'); if (b) b.addEventListener('click', openConnect);
  }
  function updateFreeNote() {
    var n = $('free-note'); if (!n) return;
    if (currentKey()) { n.hidden = true; $('build').textContent = '⚒️ Forge my game'; return; }
    n.hidden = false;
    if (freeAvailable()) { n.textContent = '⚡ No account? Your first quick game today is free (a compact game from the free Classic model, no AI art). Connect Pollen for the full forge.'; $('build').textContent = '⚡ Forge free quick game'; }
    else { n.textContent = 'You used today\'s free quick game. Connect Pollen for unlimited full forges, or come back tomorrow.'; $('build').textContent = '⚒️ Forge my game'; }
  }

  /* ---------- daily jam ---------- */
  function initJam() {
    var th = jamTheme(); $('jam-theme').textContent = th; $('jam').hidden = false;
    $('jam-use').addEventListener('click', function () {
      var cur = $('idea').value.replace(/^Game jam theme: [^.]*\.\s*/, '');
      $('idea').value = 'Game jam theme: ' + th + '. ' + (cur || ''); $('idea').focus();
      try { $('idea').setSelectionRange($('idea').value.length, $('idea').value.length); } catch (e) {}
    });
  }

  /* ---------- public arcade (static gallery.json in the repo) ---------- */
  var ARCADE = null;
  function loadArcade() {
    if (ARCADE) return Promise.resolve(ARCADE);
    return fetch('gallery.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error('gallery ' + r.status); return r.json(); })
      .then(function (j) { ARCADE = (j && j.games) || []; return ARCADE; });
  }
  function playUrl(slug) { return location.origin + location.pathname.replace(/[^/]*$/, '') + 'play/' + encodeURIComponent(slug) + '/'; }
  function renderArcade() {
    loadArcade().then(function (list) {
      $('arcade-list').innerHTML = list.map(function (g) {
        return '<a class="gitem" href="?play=' + encodeURIComponent(g.slug) + '"><img alt="" loading="lazy" src="' + esc(g.thumb) + '"><b>' + esc(g.title) + '</b><p>' + esc(g.pitch) + '</p><span class="tag">' + esc(g.made || '') + '</span></a>';
      }).join('') || '<p class="hint">No games yet.</p>';
    }).catch(function () { $('arcade-list').innerHTML = '<p class="hint">Could not load the arcade right now.</p>'; });
  }
  function submitToArcade(link, title) {
    var body = 'Game title: ' + (title || '') + '\nOne-line pitch: \nControls: \n\nShare link (paste it below if it is not already here; Gamesmith copied it to your clipboard):\n' + (link && link.length < 5000 ? link : '') + '\n\nBy submitting you agree the game can be listed in the Gamesmith public arcade. Family-friendly games only.';
    var u = REPO + '/issues/new?labels=' + encodeURIComponent('arcade-submission') + '&title=' + encodeURIComponent('[Arcade] ' + (title || 'My game')) + '&body=' + encodeURIComponent(body);
    if (link) copyText(link);
    window.open(u, '_blank', 'noopener');
  }
  function openPlay(slug) {
    $('builder').hidden = true; $('viewer').hidden = false;
    loadArcade().then(function (list) {
      var g = list.filter(function (x) { return x.slug === slug; })[0]; if (!g) throw new Error('not found');
      return fetch(g.file).then(function (r) { if (!r.ok) throw new Error('file'); return r.text(); }).then(function (code) {
        document.title = g.title + ' · play free on Gamesmith'; $('v-title').textContent = g.title;
        $('v-pitch').textContent = g.pitch + (g.controls ? ' Controls: ' + g.controls + '.' : '') + ' Click the game, then play.';
        live.win = null; $('v-frame').srcdoc = buildDoc(code, {});
        $('v-frame').onload = function () { live.win = $('v-frame').contentWindow; $('v-frame').focus(); };
        var txt = JSON.stringify({ v: 1, t: g.title, p: g.pitch, c: code, a: {} });
        wireViewer(txt);
      });
    }).catch(function () { $('v-title').textContent = 'That arcade game was not found'; });
  }
  function wireViewer(txt) {
    var go = function () { try { sessionStorage.setItem('gs_remix', txt); } catch (e) {} location.href = location.pathname; };
    $('v-remix').onclick = go; if ($('v-remix2')) $('v-remix2').onclick = go;
    $('v-full').onclick = function () { var s = $('v-frame').parentNode; (s.requestFullscreen || s.webkitRequestFullscreen || function () {}).call(s); };
  }

  /* ---------- tip jar (hidden until a URL is set in <meta name="tip-url">) ---------- */
  function initTip() {
    var m = document.querySelector('meta[name="tip-url"]'), v = m && m.content ? m.content.trim() : '';
    if (!/^https:\/\/[^\s"'<>]+$/.test(v)) return;
    $('tip-link').href = v; $('tip-wrap').hidden = false;
  }

  /* ---------- init ---------- */

  /* ===== no-sign-in sample game ===== */
  function playSample() {
    hideWelcome(true); hideAuthPrompt();
    S.running = false; S.history = []; S.assets = {}; S.engine = $('engine').value;
    S.id = 'demo-taco-dragon'; S.idea = 'A dragon who collects tacos while dodging flying broccoli. Gets faster every 10 tacos. Boss fight with a giant salad at 25.';
    S.title = 'Taco Dragon';
    S.design = { title: 'Taco Dragon', pitch: 'Collect tacos, dodge flying broccoli, and take on a giant salad.', controls: { keyboard: 'Arrows or WASD to fly', touch: 'On-screen pad' }, goal: 'Eat tacos and defeat the salad', lose: 'Hit broccoli or the salad three times' };
    $('work').hidden = false; $('agents').innerHTML = ''; $('code').hidden = true; $('idea').value = S.idea;
    var d = agentCard('designer'); d.html('<b>Taco Dragon</b>: Collect tacos, dodge flying broccoli, and take on a giant salad.<br><small>Arrows or WASD to fly</small>'); d.done('sample');
    var a = agentCard('artist'); a.say('This sample is drawn in the game itself, the way a no-art forge run works.'); a.done('sample', 'skip');
    var c = agentCard('coder'); c.say('A finished HTML5 game with keyboard and touch, sound, a score and a boss.'); c.done('sample');
    var p = agentCard('tester'); p.say('Playtested by hand: title screen, collecting, collisions, game-over and restart all work.'); p.done('sample');
    var f = agentCard('fixer'); f.say('Nothing to patch on the sample.'); f.done('skipped', 'skip');
    $('g-title').innerHTML = 'Taco Dragon <span class="demo-tag">sample</span>';
    showDemoBanner('This is a finished sample game — no sign-in needed. Click it and play (Space or tap to start). <button type="button" class="btn small" id="demo-connect-g">Connect Pollen</button> to forge a game from your own idea.');
    var b = $('demo-connect-g'); if (b) b.addEventListener('click', openConnect);
    function mountCode(code) {
      S.code = code; $('code').textContent = code;
      return showGame(code).then(function () {
        $('g-title').innerHTML = 'Taco Dragon <span class="demo-tag">sample</span>';
        setBusy(false);
        setMsg('Sample game is ready. Click it and play, or describe your own idea and forge it.', 'ok');
        $('work').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    return fetch('demo-game.html').then(function (r) { if (!r.ok) throw new Error('Could not load the sample game.'); return r.text(); })
      .then(mountCode)
      .catch(function (e) { setMsg('Could not load the sample game: ' + e.message, 'err'); });
  }

  function init() {
    var h = location.hash;
    initAuth(); initTip();
    if (/^#g=/.test(h)) { openViewer(h.slice(3)); return; }
    var playSlug = new URLSearchParams(location.search).get('play');
    if (playSlug) { openPlay(playSlug.slice(0, 60)); return; }
    $('engine').innerHTML = ENGINES.map(function (e) { return '<option value="' + e[0] + '">' + esc(e[1]) + ' (~$' + e[2].toFixed(2) + ' a game)</option>'; }).join('');
    try { var pe = localStorage.getItem('gs_engine'); if (pe) $('engine').value = pe; } catch (e) {}
    $('engine').addEventListener('change', function () { try { localStorage.setItem('gs_engine', this.value); } catch (e) {} costHint(); });
    function costHint() { var e = ENGINES.filter(function (x) { return x[0] === $('engine').value; })[0]; var extra = proExtra(); $('cost-hint').textContent = 'A full forge costs about $' + ((e ? e[2] : 0.05) + extra).toFixed(2) + ' of your Pollen with this engine' + (extra ? ' including Pro options' : ' (art adds about $0.01)') + '. Playing shared and arcade games is free.'; }
    costHint();
    ['pro-art', 'pro-music', 'pro-levels', 'pro-polish'].forEach(function (id) { $(id).addEventListener('change', costHint); });
    initJam(); renderArcade(); updateFreeNote();
    if (auth.el) auth.el.addEventListener('change', updateFreeNote);
    setTimeout(updateFreeNote, 1500);
    $('arcade-submit').addEventListener('click', function () { submitToArcade('', ''); });
    $('submit-arcade').addEventListener('click', function () { submitToArcade($('share-url').value, S.title); });
    // mark engines that are down right now
    fetch(GEN + '/text/models').then(function (r) { return r.json(); }).then(function (list) {
      var by = {}; (list || []).forEach(function (m) { by[m.name] = m; });
      [].forEach.call($('engine').options, function (o) { var m = by[o.value]; if (m && m.health && m.health.status === 'down') { o.textContent += ' (down right now)'; if (o.selected) $('engine').value = ENGINES[3][0]; } });
    }).catch(function () {});
    $('chips').innerHTML = IDEAS.map(function (t) { return '<button type="button" class="chip">' + esc(t) + '</button>'; }).join('');
    $('chips').addEventListener('click', function (e) { var b = e.target.closest('.chip'); if (b) { $('idea').value = b.textContent; $('idea').focus(); } });
    $('tweak-chips').innerHTML = TWEAKS.map(function (t) { return '<button type="button" class="chip">' + esc(t) + '</button>'; }).join('');
    $('tweak-chips').addEventListener('click', function (e) { var b = e.target.closest('.chip'); if (b) tweak(b.textContent); });
    var draft = sessionStorage.getItem(DRAFT); if (draft) $('idea').value = draft;
    $('build').addEventListener('click', build);
    $('idea').addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) build(); });
    $('tweak-go').addEventListener('click', function () { tweak(); });
    $('tweak').addEventListener('keydown', function (e) { if (e.key === 'Enter') tweak(); });
    $('undo').addEventListener('click', undo);
    $('g-restart').addEventListener('click', function () { if (S.code) mount($('frame'), S.code, S.assets).then(function () { $('frame').focus(); }); });
    $('g-full').addEventListener('click', function () { var s = $('stage'); (s.requestFullscreen || s.webkitRequestFullscreen || function () {}).call(s); });
    $('g-code').addEventListener('click', function () { $('code').hidden = !$('code').hidden; });
    $('g-dl').addEventListener('click', download);
    $('g-share').addEventListener('click', share);
    $('share-copy').addEventListener('click', function () { copyText($('share-url').value); });
    $('gallery').addEventListener('click', function (e) {
      var del = e.target.closest('[data-del]');
      if (del) { e.stopPropagation(); var id = del.getAttribute('data-del'); var l = loadGallery().filter(function (g) { return g.id !== id; }); try { localStorage.setItem(GALLERY, JSON.stringify(l)); } catch (x) {} renderGallery(); return; }
      var it = e.target.closest('.gitem'); if (it) openSaved(it.getAttribute('data-id'));
    });
    renderGallery(); loadRemix();
    if ($('play-demo')) $('play-demo').addEventListener('click', playSample);
    wireWelcome(playSample);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : globalThis);
