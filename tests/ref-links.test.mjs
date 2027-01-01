import test from 'node:test';
import assert from 'node:assert/strict';
import { REF_LINK_RE } from '../scripts/lib.mjs';

test('t.me с ?start — ловится', () => {
  assert.ok(REF_LINK_RE.test('https://t.me/bot?start=ref'));
  assert.ok(REF_LINK_RE.test('смотри https://t.me/x?start=123 тут'));
});

test('tg://resolve с параметрами — ловится', () => {
  assert.ok(REF_LINK_RE.test('tg://resolve?domain=x&start=y'));
});

test('telegram.me с параметрами — ловится', () => {
  assert.ok(REF_LINK_RE.test('https://telegram.me/bot?start=1'));
});

test('#fragment — ловится', () => {
  assert.ok(REF_LINK_RE.test('https://t.me/bot#ref'));
});

test('регистр домена и www: T.ME, www.t.me — ловятся', () => {
  assert.ok(REF_LINK_RE.test('HTTPS://T.ME/bot?start=ref'));
  assert.ok(REF_LINK_RE.test('https://WWW.t.me/bot?start=ref'));
  assert.ok(REF_LINK_RE.test('https://www.telegram.me/bot?start=ref'));
  assert.ok(REF_LINK_RE.test('https://telegram.dog/bot?start=ref'));
  assert.ok(!REF_LINK_RE.test('https://www.t.me/clean_bot'));
});

test('чистые ссылки не помечаются', () => {
  assert.ok(!REF_LINK_RE.test('https://t.me/clean_bot'));
  assert.ok(!REF_LINK_RE.test('https://t.me/clean_bot — без параметров'));
  assert.ok(!REF_LINK_RE.test('tg://join?invite=abc'));
});

test('строки таблицы с чистыми t.me-ссылками не помечаются', () => {
  const row = '| 1 | @a_bot | [t.me/a_bot](https://t.me/a_bot) |';
  assert.ok(!REF_LINK_RE.test(row));
});
