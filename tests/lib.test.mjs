// Юнит-тесты общих утилит каталога. Запуск: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyVerified,
  buildTable,
  botsRoundFloor,
  collectProblems,
  extractBadgeStamp,
  extractOgTitle,
  isMissingBotPage,
  isTmeMarkupUnrecognized,
  isWellFormed,
  renderUpdatedReadme,
  renderUpdatedReadmeEn,
  replaceBadgeStamp,
  serializeBots,
  sortBots,
  tmeEntityType,
} from '../scripts/lib.mjs';

const bot = (handle, extra = {}) => ({ handle, ...extra });

test('sortBots: строго по алфавиту, без учёта регистра, цифры раньше _', () => {
  const sorted = sortBots([bot('b_bot'), bot('A_bot'), bot('a2_bot'), bot('a_1_bot')]);
  assert.deepEqual(
    sorted.map((item) => item.handle),
    ['a2_bot', 'a_1_bot', 'A_bot', 'b_bot'],
  );
});

test('sortBots: при равенстве без регистра — по исходному написанию', () => {
  const sorted = sortBots([bot('a_bot'), bot('A_bot')]);
  assert.deepEqual(
    sorted.map((item) => item.handle),
    ['A_bot', 'a_bot'],
  );
});

test('serializeBots: канонический формат файла', () => {
  assert.equal(
    serializeBots([bot('a_bot'), bot('B_bot')]),
    '[\n  { "handle": "a_bot" },\n  { "handle": "B_bot" }\n]\n',
  );
});

test('serializeBots: нормализует порядок ключей — handle первым, verified вторым', () => {
  // Перевёрнутая запись из чужого PR раньше сохраняла порядок как есть,
  // порождая вторую «каноническую» форму файла и git-шум при npm run fix.
  const reversed = { verified: '2026-09', handle: 'a_bot' };
  assert.equal(
    serializeBots([reversed]),
    '[\n  { "handle": "a_bot", "verified": "2026-09" }\n]\n',
  );
});

test('serializeBots: идемпотентность — повторная сериализация ничего не меняет', () => {
  const once = serializeBots([{ handle: 'a_bot', verified: '2026-10' }]);
  const twice = serializeBots(JSON.parse(once));
  assert.equal(once, twice);
});

test('serializeBots: неизвестные ключи не теряются (их отругает валидация)', () => {
  const out = serializeBots([{ junk: 1, handle: 'a_bot' }]);
  assert.ok(out.includes('"handle": "a_bot"'));
  assert.ok(out.includes('"junk": 1'));
});

test('buildTable: нумерация, @-хендлы и ссылки без параметров', () => {
  const table = buildTable([bot('a_bot'), bot('B_bot')]);
  assert.equal(
    table,
    [
      '| # | Бот | Ссылка |',
      '| --- | --- | --- |',
      '| 1 | @a_bot | [t.me/a_bot](https://t.me/a_bot) |',
      '| 2 | @B_bot | [t.me/B_bot](https://t.me/B_bot) |',
    ].join('\n'),
  );
  assert.ok(!table.includes('?'));
});

test('collectProblems: чистая отсортированная база — без проблем', () => {
  assert.deepEqual(collectProblems([bot('a_bot'), bot('b_bot')], ''), []);
});

test('collectProblems: дубликаты без учёта регистра', () => {
  const problems = collectProblems([bot('Foo_bot'), bot('foo_bot')], '');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /дубликат/);
});

test('collectProblems: некорректный хендл', () => {
  const problems = collectProblems([bot('ab')], '');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /username Telegram/);
});

test('collectProblems: лишние поля запрещены', () => {
  const problems = collectProblems([{ handle: 'a_bot', note: 'x' }], '');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /неизвестные поля/);
});

test('collectProblems: несортированный список', () => {
  const problems = collectProblems([bot('b_bot'), bot('a_bot')], '');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /не отсортирован/);
});

test('collectProblems: реферальные параметры в README', () => {
  const problems = collectProblems([bot('a_bot')], 'https://t.me/a_bot?start=ref');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /ссылка с параметрами/);
});

test('collectProblems: двойные маркеры таблицы ловятся (было невидимо для валидации)', () => {
  const double = `<!-- BOTS:START -->\n| 1 |\n<!-- BOTS:END -->\n\n<!-- BOTS:START -->\n| 2 |\n<!-- BOTS:END -->\n`;
  const problems = collectProblems([bot('a_bot')], double);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /ровно по одному маркеру/);
  assert.match(problems[0], /START=2, END=2/);
});

test('collectProblems: одна пара маркеров — без проблем', () => {
  const ok = `# T\n\n<!-- BOTS:START -->\n| 1 |\n<!-- BOTS:END -->\n`;
  assert.deepEqual(collectProblems([bot('a_bot')], ok), []);
});

test('collectProblems: END раньше START ловится', () => {
  const inverted = `<!-- BOTS:END -->\n\n<!-- BOTS:START -->\n`;
  const problems = collectProblems([bot('a_bot')], inverted);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /раньше/);
});

test('collectProblems: без маркеров вовсе — молчит (контракт пустого текста)', () => {
  // Пустой текст — легаси-контракт (тесты передают ''), отсутствие маркеров
  // ловит renderUpdatedReadme с понятной ошибкой. Здесь фиксируем, что
  // проверка маркеров не ломает этот контракт.
  assert.deepEqual(collectProblems([bot('a_bot')], ''), []);
  assert.deepEqual(collectProblems([bot('a_bot')], '# нет маркеров'), []);
});

test('buildTable: колонка «Проверено» появляется при наличии verified', () => {
  const table = buildTable([bot('a_bot', { verified: '2026-10' }), bot('b_bot')]);
  assert.equal(
    table,
    [
      '| # | Бот | Проверено | Ссылка |',
      '| --- | --- | --- | --- |',
      '| 1 | @a_bot | 2026-10 | [t.me/a_bot](https://t.me/a_bot) |',
      '| 2 | @b_bot | — | [t.me/b_bot](https://t.me/b_bot) |',
    ].join('\n'),
  );
});

test('buildTable: без verified колонки «Проверено» нет', () => {
  assert.ok(!buildTable([bot('a_bot')]).includes('Проверено'));
});

test('collectProblems: verified формата YYYY-MM допускается', () => {
  assert.deepEqual(collectProblems([bot('a_bot', { verified: '2026-10' })], ''), []);
});

test('collectProblems: некорректный verified отклоняется', () => {
  const problems = collectProblems([bot('a_bot', { verified: '2026-1' })], '');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /verified/);
});

const readmeFixture = (rows, badge = 'updated-2026.01') =>
  `# Title\n\n[![Updated](https://img.shields.io/badge/${badge}-brightgreen)](https://x)\n\n<!-- BOTS:START -->\n${rows}\n<!-- BOTS:END -->\n\nTail\n`;

test('renderUpdatedReadme: обновляет таблицу и бейдж, текст вокруг маркеров сохраняется', () => {
  const { updated, changed } = renderUpdatedReadme(readmeFixture('| stale |'), [bot('a_bot'), bot('b_bot')], new Date(2026, 9, 4));
  assert.equal(changed, true);
  assert.ok(updated.includes('updated-2026.10-brightgreen'));
  assert.ok(updated.includes('| 1 | @a_bot |'));
  assert.ok(updated.includes('| 2 | @b_bot |'));
  assert.ok(!updated.includes('| stale |'));
  assert.ok(updated.startsWith('# Title'));
  assert.ok(updated.endsWith('Tail\n'));
});

test('renderUpdatedReadme: идемпотентность (повторный запуск ничего не меняет)', () => {
  const bots = [bot('a_bot'), bot('b_bot')];
  const first = renderUpdatedReadme(readmeFixture('| stale |'), bots, new Date(2026, 9, 4));
  const second = renderUpdatedReadme(first.updated, bots, new Date(2026, 10, 20));
  assert.equal(second.changed, false);
  assert.equal(second.updated, first.updated);
});

test('renderUpdatedReadme: вычищает ручные реферальные параметры из таблицы', () => {
  const rows = '| 1 | @a_bot | [t.me/a_bot](https://t.me/a_bot?start=ref) |';
  const { updated } = renderUpdatedReadme(readmeFixture(rows), [bot('a_bot')], new Date(2026, 9, 4));
  assert.ok(!updated.includes('?start='));
});

test('renderUpdatedReadme: падает без маркеров', () => {
  assert.throws(() => renderUpdatedReadme('# no markers', [bot('a_bot')]), /маркеры/);
});

const LIVE_HTML = '    <meta property="og:title" content="BotFather">';
const DEAD_HTML =
  '    <meta name="robots" content="noindex, nofollow"><meta property="og:title" content="Telegram: Contact @zzz_dead_bot_2026_xyz">';

test('extractOgTitle: имя живого бота и контакт-заглушка мёртвого', () => {
  assert.equal(extractOgTitle(LIVE_HTML), 'BotFather');
  assert.equal(extractOgTitle(DEAD_HTML), 'Telegram: Contact @zzz_dead_bot_2026_xyz');
  assert.equal(extractOgTitle('<html></html>'), '');
  assert.equal(extractOgTitle('no meta tags at all'), '');
});

test('isMissingBotPage: мёртвый хендл при точном совпадении, без учёта регистра', () => {
  assert.equal(isMissingBotPage(DEAD_HTML, 'zzz_dead_bot_2026_xyz'), true);
  assert.equal(isMissingBotPage(DEAD_HTML, 'ZZZ_DEAD_BOT_2026_XYZ'), true);
  assert.equal(isMissingBotPage(DEAD_HTML, 'other_bot'), false);
  assert.equal(isMissingBotPage(LIVE_HTML, 'BotFather'), false);
});

const readmeEnFixture = (badge = 'updated-2026.01', ...counts) =>
  `# Title\n\n[![Updated](https://img.shields.io/badge/${badge}-brightgreen)](x)\n` +
  counts.map((c) => `\nText with ${c} bots and ${c} VPN bots.\n`).join('') +
  `\nTail\n`;

test('renderUpdatedReadmeEn: обновляет бейдж и метки числа ботов', () => {
  const source = readmeEnFixture('updated-2026.01', '100+', '100+');
  const { updated, changed } = renderUpdatedReadmeEn(
    source,
    Array.from({ length: 203 }, (_, i) => bot(`b${String(i).padStart(2, '0')}_bot`)),
    '2026.10',
  );
  assert.equal(changed, true);
  assert.ok(updated.includes('updated-2026.10-brightgreen'));
  assert.ok(updated.includes('200+ bots'));
  assert.ok(updated.includes('200+ VPN bots'));
  assert.ok(!updated.includes('100+'));
});

test('renderUpdatedReadmeEn: малый каталог — не меньше «100+ bots»', () => {
  const small = Array.from({ length: 42 }, (_, i) => bot(`b${String(i).padStart(2, '0')}_bot`));
  const { updated } = renderUpdatedReadmeEn(readmeEnFixture('updated-2026.01', '300+', '300+'), small, '2026.10');
  assert.ok(updated.includes('100+ bots'));
  assert.ok(updated.includes('100+ VPN bots'));
  assert.ok(!updated.includes('300+ bots'));
  assert.ok(!updated.includes('300+ VPN bots'));
  assert.ok(!/\b0\+ bots/.test(updated));
});

test('renderUpdatedReadmeEn: идемпотентность — одинаковый stamp не меняет файл', () => {
  const bots = Array.from({ length: 203 }, (_, i) => bot(`b${String(i).padStart(2, '0')}_bot`));
  const stale = readmeEnFixture('updated-2026.01', '100+', '100+');
  const first = renderUpdatedReadmeEn(stale, bots, '2026.10');
  const second = renderUpdatedReadmeEn(first.updated, bots, '2026.10');
  assert.equal(first.changed, true);
  assert.deepEqual(second, { updated: first.updated, changed: false });
});

test('renderUpdatedReadmeEn: без файла (present=false) — текст не меняется', () => {
  const result = renderUpdatedReadmeEn('anything', [bot('a_bot')], '2026.10', false);
  assert.deepEqual(result, { updated: 'anything', changed: false });
});

test('renderUpdatedReadmeEn: null/некорректный stamp — ошибка, битого бейджа updated-null не будет', () => {
  const source = readmeEnFixture('updated-2026.01');
  assert.throws(() => renderUpdatedReadmeEn(source, [bot('a_bot')], null), /штамп/);
  assert.throws(() => renderUpdatedReadmeEn(source, [bot('a_bot')], '20261.1'), /штамп/);
  assert.throws(() => renderUpdatedReadmeEn(source, [bot('a_bot')], '2026.13'), /штамп/);
});

test('botsRoundFloor: минимум «100+», дальше — округление вниз до сотни', () => {
  assert.equal(botsRoundFloor(Array(50).fill({})), '100+');
  assert.equal(botsRoundFloor(Array(99).fill({})), '100+');
  assert.equal(botsRoundFloor(Array(100).fill({})), '100+');
  assert.equal(botsRoundFloor(Array(204).fill({})), '200+');
  assert.equal(botsRoundFloor(Array(299).fill({})), '200+');
});

test('extractBadgeStamp: штамп из бейджа, null при отсутствии/повреждении', () => {
  assert.equal(extractBadgeStamp('[![Updated](https://img.shields.io/badge/updated-2026.10-brightgreen)](x)'), '2026.10');
  assert.equal(extractBadgeStamp('no badge here'), null);
  assert.equal(extractBadgeStamp('[![U](https://img.shields.io/badge/updated2026.10-brightgreen)](x)'), null);
});

test('replaceBadgeStamp: заменяет все бейджи updated, не только первый', () => {
  const source = [
    '[![U](https://img.shields.io/badge/updated-2026.01-brightgreen)](x)',
    '[![U2](https://img.shields.io/badge/updated-2025.12-brightgreen)](y)',
  ].join('\n');
  const updated = replaceBadgeStamp(source, '2026.10');
  assert.equal((updated.match(/updated-2026\.10-brightgreen/g) || []).length, 2);
  assert.ok(!updated.includes('updated-2026.01'));
  assert.ok(!updated.includes('updated-2025.12'));
});

const LIVE_HTML_FULL =
  '    <meta property="og:title" content="BotFather"><meta property="og:description" content="BotFather is the one bot to rule them all.">';

test('tmeEntityType: бот по @handle в extra и кнопке Start Bot', () => {
  const html =
    '<meta property="og:title" content="Bot"><meta property="og:description" content="VPN bot"><div class="tgme_page_extra">@some_bot</div><div class="tgme_page_action"><a class="tgme_action_button_new" href="tg://resolve?domain=some_bot">Start Bot</a></div>';
  assert.equal(tmeEntityType(html, 'some_bot'), 'bot');
});

test('tmeEntityType: личный аккаунт с @handle в extra — не бот (Send Message)', () => {
  const html =
    '<meta property="og:title" content="Person"><meta property="og:description" content="You can contact @someuser right away."><div class="tgme_page_extra">@someuser</div><div class="tgme_page_action"><a class="tgme_action_button_new" href="tg://resolve?domain=someuser">Send Message</a></div>';
  assert.equal(tmeEntityType(html, 'someuser'), 'user');
});

test('tmeEntityType: бот с описанием «You can contact @…» и кнопкой Start Bot — бот', () => {
  const html =
    '<meta property="og:title" content="Person"><meta property="og:description" content="You can contact @some_bot right away."><div class="tgme_page_extra">@some_bot</div><div class="tgme_page_action"><a class="tgme_action_button_new" href="tg://resolve?domain=some_bot">Start Bot</a></div>';
  assert.equal(tmeEntityType(html, 'some_bot'), 'bot');
});

test('tmeEntityType: канал и группа определяются по счётчикам', () => {
  assert.equal(
    tmeEntityType('<div class="tgme_page_extra">12 345 subscribers</div>', 'somechannel'),
    'channel',
  );
  assert.equal(tmeEntityType('<div class="tgme_page_extra">1 234 members</div>', 'somegroup'), 'group');
});

test('isTmeMarkupUnrecognized: живая страница распознаётся, битая/пустая разметка — нет', () => {
  assert.equal(isTmeMarkupUnrecognized(LIVE_HTML_FULL), false);
  assert.equal(isTmeMarkupUnrecognized('<html></html>'), true);
  assert.equal(isTmeMarkupUnrecognized('<meta property="og:title" content="BotFather">'), true);
  assert.equal(isTmeMarkupUnrecognized('<meta property="og:title" content="BotFather"><meta property="og:description" content="">'), true);
  assert.equal(isTmeMarkupUnrecognized(''), true);
});

const ok = (handle) => ({ handle, status: 'ok' });
const dead = (handle) => ({ handle, status: 'dead' });
const unreachable = (handle) => ({ handle, status: 'unreachable' });

test('applyVerified: живым ставит месяц проверки, мёртвым снимает, unreachable не трогает', () => {
  const bots = [bot('a_bot'), bot('b_bot', { verified: '2026-09' }), bot('c_bot', { verified: '2026-09' }), bot('d_bot', { verified: '2026-09' })];
  const results = [ok('a_bot'), ok('b_bot'), dead('c_bot'), unreachable('d_bot')];
  const { bots: stamped, changed } = applyVerified(bots, results, '2026-10');
  assert.equal(changed, 3);
  assert.deepEqual(stamped[0], { handle: 'a_bot', verified: '2026-10' });
  assert.equal(stamped[1].verified, '2026-10');
  assert.equal(stamped[2].verified, undefined);
  assert.equal('verified' in stamped[2], false);
  assert.equal(stamped[3].verified, '2026-09');
});

test('applyVerified: идемпотентность — повторный прогон того же месяца без изменений', () => {
  const first = applyVerified([bot('a_bot')], [ok('a_bot')], '2026-10');
  const second = applyVerified(first.bots, [ok('a_bot')], '2026-10');
  assert.equal(second.changed, 0);
  assert.deepEqual(second.bots, first.bots);
});

test('applyVerified: не понижает более новый ручной verified', () => {
  const bots = [bot('a_bot', { verified: '2027-01' })];
  const { bots: stamped, changed } = applyVerified(bots, [ok('a_bot')], '2026-10');
  assert.equal(changed, 0);
  assert.equal(stamped[0].verified, '2027-01');
});

test('applyVerified: старый verified обновляется на текущий месяц', () => {
  const bots = [bot('a_bot', { verified: '2026-08' })];
  const { bots: stamped, changed } = applyVerified(bots, [ok('a_bot')], '2026-10');
  assert.equal(changed, 1);
  assert.equal(stamped[0].verified, '2026-10');
});

test('applyVerified: не мутирует исходный массив', () => {
  const bots = [bot('a_bot')];
  applyVerified(bots, [ok('a_bot')], '2026-10');
  assert.deepEqual(bots, [bot('a_bot')]);
});

test('applyVerified: боты вне результатов проверки не меняются', () => {
  const bots = [bot('a_bot'), bot('z_bot')];
  const { bots: stamped, changed } = applyVerified(bots, [ok('a_bot')], '2026-10');
  assert.equal(changed, 1);
  assert.deepEqual(stamped[1], { handle: 'z_bot' });
});

test('applyVerified: хендлы нечувствительны к регистру', () => {
  const { bots: stamped, changed } = applyVerified([bot('A_bot')], [ok('a_bot')], '2026-10');
  assert.equal(changed, 1);
  assert.equal(stamped[0].verified, '2026-10');
});

test('applyVerified + buildTable: колонка «Проверено» появляется после простановки', () => {
  const { bots: stamped } = applyVerified([bot('a_bot')], [ok('a_bot')], '2026-10');
  const table = buildTable(stamped);
  assert.ok(table.includes('| # | Бот | Проверено | Ссылка |'));
  assert.ok(table.includes('| 1 | @a_bot | 2026-10 |'));
});

test('isWellFormed: корректные записи проходят', () => {
  assert.equal(isWellFormed([bot('a_bot'), bot('b_bot', { verified: '2026-10' })]), true);
  assert.equal(isWellFormed([]), true);
});

test('isWellFormed: нестроковый handle отклоняется (иначе sort-bots молча перепишет файл)', () => {
  assert.equal(isWellFormed([{ handle: 123 }]), false);
  assert.equal(isWellFormed([{ handle: null }]), false);
  assert.equal(isWellFormed([{ handle: 'a_bot' }, { handle: 123 }]), false);
});

test('isWellFormed: не-объекты и null отклоняются', () => {
  assert.equal(isWellFormed([null]), false);
  assert.equal(isWellFormed([42]), false);
  assert.equal(isWellFormed(['a_bot']), false);
  assert.equal(isWellFormed([['a_bot']]), false);
  assert.equal(isWellFormed([{}]), false);
});
