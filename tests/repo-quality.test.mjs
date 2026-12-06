// Тесты качества репозитория: непокрытые ветки lib.mjs, валидация liveness/seed-deaths,
// корректный лог нового снапшота в check-links, coverage-badge-json, гигиена workflows и README.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  applyVerified,
  collectProblems,
  collectSeedDeathProblems,
  computeLivenessStats,
  livenessProblems,
} from '../scripts/lib.mjs';
import { validateSchemaFiles } from '../scripts/validate-schema.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------- lib.mjs: ранее непокрытые ветки и новые контракты ----------

test('applyVerified: статус notbot снимает verified, как и dead', () => {
  const bots = [
    { handle: 'chan_with_v', verified: '2026-11' },
    { handle: 'chan_no_v' },
  ];
  const results = [
    { handle: 'chan_with_v', status: 'notbot' },
    { handle: 'chan_no_v', status: 'notbot' },
  ];
  const { bots: stamped, changed } = applyVerified(bots, results, '2026-12');
  assert.equal(changed, 1);
  assert.equal('verified' in stamped[0], false);
  assert.deepEqual(stamped[1], { handle: 'chan_no_v' });
});

test('collectProblems: отлавливает null, не-объект и нестроковый handle', () => {
  const problems = collectProblems([null, ['arr'], { handle: 42 }], '');
  assert.equal(problems.length, 3);
  assert.match(problems[0], /запись должна быть объектом/);
  assert.match(problems[1], /запись должна быть объектом/);
  assert.match(problems[2], /"handle" обязательно и должно быть строкой/);
});

test('livenessProblems: проверяет notbot, minimum: 0, extra-поля и сумму total', () => {
  const schema = JSON.parse(readFileSync(path.join(ROOT, 'schema/liveness.schema.json'), 'utf8'));
  const bad = {
    date: '2026-12-06',
    total: 5,
    ok: 1,
    dead: -1,
    unreachable: 0,
    notbot: 'много',
    extra: true,
    statuses: { a_bot: 'ok' },
  };
  const problems = livenessProblems(bad, schema);
  assert.ok(problems.some((p) => p.includes('неизвестное поле "extra"')));
  assert.ok(problems.some((p) => p.includes('"dead" должно быть >= 0')));
  assert.ok(problems.some((p) => p.includes('"notbot" должно быть целым')));
  assert.ok(problems.some((p) => p.includes('не совпадает с total')));

  const sumMismatch = {
    date: '2026-12-06',
    total: 2,
    ok: 1,
    dead: 0,
    unreachable: 0,
    notbot: 0,
    statuses: { a_bot: 'ok', b_bot: 'ok' },
  };
  const sumProblems = livenessProblems(sumMismatch, schema);
  assert.ok(sumProblems.some((p) => p.includes('не равен сумме счётчиков')));
});

test('collectSeedDeathProblems: ловит кривые даты, порядок дат, дубли и плохой хендл', () => {
  assert.ok(collectSeedDeathProblems([]).length > 0);
  const problems = collectSeedDeathProblems({
    _comment: 'meta ignored',
    bad: { diedOn: '2026-02-31' },
    Foo_bot: { firstSeen: '2026-11-10', diedOn: '2026-11-01', note: '  ' },
    foo_BOT: { diedOn: '2026-11-05' },
  });
  assert.ok(problems.some((p) => p.includes('некорректный Telegram-хендл')));
  assert.ok(problems.some((p) => p.includes('валидной датой YYYY-MM-DD')));
  assert.ok(problems.some((p) => p.includes('дубликат без учёта регистра')));
  assert.ok(problems.some((p) => p.includes('позже diedOn')));
  assert.ok(problems.some((p) => p.includes('непустой строкой')));
});

test('computeLivenessStats: weekly сохраняет notbot', () => {
  const stats = computeLivenessStats([
    { date: '2026-12-06', total: 2, ok: 1, dead: 0, unreachable: 0, notbot: 1, statuses: { a_bot: 'ok', ch_bot: 'notbot' } },
  ]);
  assert.equal(stats.weekly[0].notbot, 1);
});

// ---------- Реальные данные liveness и seed-deaths ----------

test('data/liveness: все реальные снапшоты и seed-deaths проходят контракт', () => {
  const livenessDir = path.join(ROOT, 'data/liveness');
  const files = readdirSync(livenessDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  assert.ok(files.length > 0, 'ожидается хотя бы один снапшот');
  for (const file of files) {
    const { errors } = validateSchemaFiles(path.join(livenessDir, file), path.join(ROOT, 'schema/liveness.schema.json'));
    assert.deepEqual(errors, [], `${file}: ${errors.join('; ')}`);
  }
  const seed = JSON.parse(readFileSync(path.join(livenessDir, 'seed-deaths.json'), 'utf8'));
  assert.deepEqual(collectSeedDeathProblems(seed), []);
});

test('validate.mjs: в песочнице с data/liveness отлавливает битый seed-deaths.json', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'vpn-val-liv-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const d of ['scripts', 'schema', 'data/liveness']) mkdirSync(path.join(dir, d), { recursive: true });
  for (const f of ['lib.mjs', 'validate.mjs']) copyFileSync(path.join(ROOT, 'scripts', f), path.join(dir, 'scripts', f));
  copyFileSync(path.join(ROOT, 'schema/liveness.schema.json'), path.join(dir, 'schema/liveness.schema.json'));
  writeFileSync(path.join(dir, 'data/bots.json'), '[\n  { "handle": "alpha_bot" }\n]\n');
  writeFileSync(path.join(dir, 'README.md'), '# T\n\n<!-- BOTS:START -->\n| 1 | @alpha_bot |\n<!-- BOTS:END -->\n');
  writeFileSync(path.join(dir, 'data/liveness/seed-deaths.json'), JSON.stringify({ alpha_bot: { diedOn: '2026-02-30' } }));

  const res = spawnSync(process.execPath, ['scripts/validate.mjs'], { cwd: dir, encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.match(`${res.stdout}${res.stderr}`, /seed-deaths.*diedOn/);
});

// ---------- check-links.mjs: лог нового / неизменённого / обновлённого снапшота ----------

test('check-links: новый снапшот пишет «записан», повтор с ростом — «обновлён»', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'linkcheck-snaplog-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'scripts'));
  mkdirSync(path.join(dir, 'data'));
  for (const file of ['lib.mjs', 'check-links.mjs']) {
    copyFileSync(path.join(ROOT, 'scripts', file), path.join(dir, 'scripts', file));
  }
  const runWithBots = (botsJson) => {
    writeFileSync(path.join(dir, 'data/bots.json'), botsJson);
    const runner = `
      const live = '<meta property="og:title" content="Name"><meta property="og:description" content="Description"><div class="tgme_page_extra">@HANDLE</div>';
      globalThis.fetch = async (url) => {
        const handle = new URL(url).pathname.slice(1);
        if (handle === 'zzz_dead_bot_2026_xyz') return new Response('<meta property="og:title" content="Telegram: Contact @' + handle + '"><meta property="og:description" content="Contact">');
        return new Response(live.replace('HANDLE', handle));
      };
      process.argv = [process.execPath, 'check-links.mjs'];
      await import(${JSON.stringify(pathToFileURL(path.join(dir, 'scripts/check-links.mjs')).href)});
    `;
    const res = spawnSync(process.execPath, ['--input-type=module', '--eval', runner], { cwd: dir, encoding: 'utf8', timeout: 30000 });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    return res.stdout;
  };

  const first = runWithBots('[{"handle":"alpha_bot"}]');
  assert.match(first, /liveness: снапшот записан —/);
  assert.doesNotMatch(first, /состав каталога изменился/);

  const second = runWithBots('[{"handle":"alpha_bot"}]');
  assert.match(second, /уже существует — не перезаписываю/);

  const third = runWithBots('[{"handle":"alpha_bot"},{"handle":"beta_bot"}]');
  assert.match(third, /liveness: снапшот обновлён \(состав каталога изменился\)/);
});

// ---------- coverage-badge-json.mjs ----------

test('coverage-badge-json: цвета по порогам и отказ на невалидном проценте', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cov-badge-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = path.join(ROOT, 'scripts/coverage-badge-json.mjs');

  for (const [pct, expectedColor, expectedMsg] of [
    ['94.4', 'brightgreen', '94.4%'],
    ['85', 'green', '85%'],
    ['72.34', 'yellow', '72.3%'],
    ['50', 'red', '50%'],
  ]) {
    const out = path.join(dir, `cov-${pct}.json`);
    execFileSync(process.execPath, [script, pct, out], { encoding: 'utf8' });
    const parsed = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(parsed.color, expectedColor);
    assert.equal(parsed.message, expectedMsg);
  }

  const bad = spawnSync(process.execPath, [script, 'abc'], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
});

// ---------- Workflows hygiene & README consistency ----------

test('workflows: все uses: зафиксированы по 40-символьному commit SHA', () => {
  const wfDir = path.join(ROOT, '.github/workflows');
  const files = readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(files.includes('stale-prs.yml'), 'stale-prs.yml должен существовать');
  for (const file of files) {
    const text = readFileSync(path.join(wfDir, file), 'utf8');
    const usesMatches = [...text.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)].map((m) => m[1]);
    assert.ok(usesMatches.length > 0, `${file}: не найдены uses`);
    for (const ref of usesMatches) {
      assert.match(ref, /^[^@]+@[0-9a-f]{40}$/, `${file}: экшен ${ref} должен быть закреплён по полному SHA`);
    }
  }
});

test('stale-prs.yml: проверка прав, валидации days, сортировки и экранирования таблицы', () => {
  const wf = readFileSync(path.join(ROOT, '.github/workflows/stale-prs.yml'), 'utf8');
  assert.match(wf, /issues:\s*write/);
  assert.match(wf, /pull-requests:\s*read/);
  assert.match(wf, /\[\[ "\$DAYS" =~ \^\[1-9\]\[0-9\]\*\$ \]\]/);
  assert.match(wf, /sort_by\(\.updatedAt\)/);
  assert.match(wf, /select\(\.title == \$title\)/);
  assert.match(wf, /gsub\("\\\\\|"/);
});

test('README и README_EN: рабочие якоря оглавления и синхронизированный бейдж coverage', () => {
  for (const file of ['README.md', 'README_EN.md']) {
    const text = readFileSync(path.join(ROOT, file), 'utf8');
    assert.match(text, /coverage(?:\/|%2F)coverage\.json/i, `${file}: должен содержать бейдж coverage`);
    const outside = text.replace(/<!-- BOTS:START -->[\s\S]*?<!-- BOTS:END -->/, '');
    const headings = new Set(
      [...outside.matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) =>
        m[1].trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-'),
      ),
    );
    const anchors = [...outside.matchAll(/\]\(#([^)]+)\)/g)].map((m) => m[1]);
    assert.ok(anchors.length > 0, `${file}: ожидается оглавление с якорями`);
    for (const anchor of anchors) {
      assert.ok(headings.has(anchor), `${file}: битый якорь #${anchor}`);
    }
  }
});

test('loadBots: падает с понятной ошибкой при отсутствии или битом JSON', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'vpn-loadbots-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'scripts'));
  mkdirSync(path.join(dir, 'data'));
  copyFileSync(path.join(ROOT, 'scripts/lib.mjs'), path.join(dir, 'scripts/lib.mjs'));
  writeFileSync(path.join(dir, 'data/bots.json'), '{not-json');
  const libUrl = pathToFileURL(path.join(dir, 'scripts/lib.mjs')).href;
  const run = spawnSync(
    process.execPath,
    ['--input-type=module', '--eval', `import { loadBots } from ${JSON.stringify(libUrl)}; loadBots();`],
    { cwd: dir, encoding: 'utf8' },
  );
  assert.equal(run.status, 1);
  assert.match(run.stderr, /не удалось прочитать data\/bots\.json/);
  assert.ok(existsSync(path.join(dir, 'data/bots.json')));
});
