import test from 'node:test';
import assert from 'node:assert/strict';
import { CANARY_DEAD, checkCanary } from '../scripts/check-links.mjs';

function livePage(handle) {
  return `<meta property="og:title" content="${handle}"><meta property="og:description" content="Bot description"><div class="tgme_page_extra">@${handle}</div>`;
}

function missingPage(handle) {
  return `<meta property="og:title" content="Telegram: Contact @${handle}"><meta property="og:description" content="Contact">`;
}

test('CANARY_DEAD — валидный Telegram-хендл', () => {
  assert.match(CANARY_DEAD, /^[A-Za-z0-9_]{5,32}$/);
});

test('checkCanary: живые и мёртвые страницы распознаются', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async (url) => {
    const handle = new URL(url).pathname.slice(1);
    const html = handle === CANARY_DEAD ? missingPage(handle) : livePage(handle);
    return new Response(html, { status: 200 });
  };
  assert.deepEqual(await checkCanary(), { ok: true });
});

test('checkCanary: ожившая мёртвая канарейка — предупреждение, не блокировка', async (t) => {
  const originalFetch = globalThis.fetch;
  const warnings = [];
  const originalWarn = console.warn;
  t.after(() => {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  });
  console.warn = (...args) => warnings.push(args.join(' '));
  globalThis.fetch = async (url) => {
    const handle = new URL(url).pathname.slice(1);
    return new Response(livePage(handle), { status: 200 });
  };
  assert.deepEqual(await checkCanary(), { ok: true });
  assert.ok(warnings.some((line) => line.includes(CANARY_DEAD)));
});
