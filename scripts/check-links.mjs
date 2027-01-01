// Проверяет доступность всех ботов каталога через их t.me-страницы.
// Живой хендл: og:title содержит имя бота. Удалённый: заглушка «Telegram: Contact @handle».
//
// Запуск: node scripts/check-links.mjs [--out link-report.md] [--no-fail] [--stamp-verified]
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DATA_PATH,
  applyVerified,
  handleFormatProblem,
  isMissingBotPage,
  isTmeMarkupUnrecognized,
  isWellFormed,
  loadBots,
  serializeBots,
  sortBots,
  tmeEntityType,
} from './lib.mjs';

const CONCURRENCY = 2;
const REQUEST_TIMEOUT_MS = 20000;
const BATCH_PAUSE_MS = 2500;
const EMPTY_RESPONSE_STREAK_LIMIT = 8;
export const CANARY_LIVE = 'BotFather';
export const CANARY_DEAD = 'zzz_dead_bot_2026_xyz';
const USER_AGENT = 'Mozilla/5.0 (link-checker; +https://github.com/wwewtech/vpn_telegram_2027)';
const EMPTY_PAGE_DETAIL = 'пустая страница t.me';

export class MethodError extends Error {}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchPage(handle, attempt = 1) {
  const url = `https://t.me/${handle}`;
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!response.ok) return { handle, status: 'unreachable', detail: `HTTP ${response.status}` };
    const html = await response.text();
    if (isMissingBotPage(html, handle)) {
      return { handle, status: 'dead', detail: 'страница-заглушка «Contact» — хендл не существует' };
    }
    if (isTmeMarkupUnrecognized(html)) {
      if (attempt < 3) {
        await sleep(3000);
        return fetchPage(handle, attempt + 1);
      }
      return { handle, status: 'unreachable', detail: `${EMPTY_PAGE_DETAIL} (нет og:title) — троттлинг` };
    }
    const entityType = tmeEntityType(html, handle);
    if (entityType === 'channel') {
      return {
        handle,
        status: 'notbot',
        detail: 'это КАНАЛ (N subscribers), а не бот — каталог принимает только ботов',
      };
    }
    if (entityType === 'group') {
      return {
        handle,
        status: 'notbot',
        detail: 'это ГРУППА (N members), а не бот — каталог принимает только ботов',
      };
    }
    if (entityType === 'user') {
      return {
        handle,
        status: 'notbot',
        detail: 'это личный аккаунт (Send Message), а не бот — каталог принимает только ботов',
      };
    }
    return { handle, status: 'ok' };
  } catch (error) {
    if (error instanceof MethodError) throw error;
    if (attempt < 2) {
      await sleep(2000);
      return fetchPage(handle, attempt + 1);
    }
    return {
      handle,
      status: 'unreachable',
      detail: String(error && error.message ? error.message : error),
    };
  }
}

async function fetchTme(handle) {
  const response = await fetch(`https://t.me/${handle}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

export async function checkCanary() {
  try {
    const liveHtml = await fetchTme(CANARY_LIVE);
    if (isTmeMarkupUnrecognized(liveHtml)) {
      return {
        ok: false,
        detail: `живая страница @${CANARY_LIVE} не распознана (нет og:title или og:description пуст)`,
      };
    }
    if (isMissingBotPage(liveHtml, CANARY_LIVE)) {
      return { ok: false, detail: `живая страница @${CANARY_LIVE} ошибочно распознана как заглушка «Contact»` };
    }
    const liveType = tmeEntityType(liveHtml, CANARY_LIVE);
    if (liveType === null) {
      console.warn(
        `⚠ Помеха: у @${CANARY_LIVE} страница без tgme_page_extra (og:title жив) — вероятно троттлинг: детектор типа не-ботов отключён в этом прогоне.`,
      );
    } else if (liveType !== 'bot') {
      return {
        ok: false,
        detail: `у @${CANARY_LIVE} тип ${JSON.stringify(liveType)} вместо «bot» — детектор не-ботов больше не надёжен`,
      };
    }
  } catch (error) {
    return {
      ok: false,
      detail: `живая канарейка @${CANARY_LIVE}: ${String(error && error.message ? error.message : error)}`,
    };
  }

  try {
    const deadHtml = await fetchTme(CANARY_DEAD);
    if (!isMissingBotPage(deadHtml, CANARY_DEAD)) {
      if (isTmeMarkupUnrecognized(deadHtml)) {
        return { ok: false, detail: `страница @${CANARY_DEAD} без og:title — невалидный хендл или разметка изменилась` };
      }
      console.warn(`⚠ Помеха: мёртвая канарейка @${CANARY_DEAD} отвечает как ЖИВАЯ страница — вероятно, хендл зарегистрировали.`);
      console.warn('  Метод проверки живых/мёртвых страниц при этом работает — продолжаю.');
      console.warn('  Действие: смените CANARY_DEAD в scripts/check-links.mjs на свежий незанятый хендл.');
    }
  } catch (error) {
    return {
      ok: false,
      detail: `мёртвая канарейка @${CANARY_DEAD}: ${String(error && error.message ? error.message : error)}`,
    };
  }
  return { ok: true };
}

function isEmptyPageResult(item) {
  return item.status === 'unreachable' && typeof item.detail === 'string' && item.detail.startsWith(EMPTY_PAGE_DETAIL);
}

export async function checkAll(bots) {
  const results = [];
  let emptyStreak = 0;
  for (let index = 0; index < bots.length; index += CONCURRENCY) {
    const batch = bots.slice(index, index + CONCURRENCY);
    const settled = await Promise.all(batch.map((bot) => fetchPage(bot.handle)));
    for (const item of settled) {
      if (isEmptyPageResult(item)) {
        emptyStreak += 1;
        if (emptyStreak >= EMPTY_RESPONSE_STREAK_LIMIT) {
          throw new MethodError(
            `рейт-лимит t.me: ${emptyStreak} пустых ответов подряд — дальнейшие результаты недостоверны`,
          );
        }
      } else {
        emptyStreak = 0;
      }
    }
    results.push(...settled);
    const done = Math.min(index + CONCURRENCY, bots.length);
    console.log(`Проверено ${done}/${bots.length}...`);
    if (done < bots.length) await sleep(BATCH_PAUSE_MS);
  }
  return results;
}

export function renderReport(results, checkedAt) {
  const dead = results.filter((item) => item.status === 'dead');
  const unreachable = results.filter((item) => item.status === 'unreachable');
  const notbot = results.filter((item) => item.status === 'notbot');
  if (dead.length === 0 && unreachable.length === 0 && notbot.length === 0) return '';
  const lines = [`## Автопроверка ссылок: ${checkedAt}`, '', `Проверено ботов: ${results.length}. Подозрительных: ${dead.length + notbot.length}.`];
  if (dead.length > 0) {
    lines.push(
      '',
      `### Возможно удалены (${dead.length})`,
      '',
      '| Бот | Ссылка | Статус |',
      '| --- | --- | --- |',
      ...dead.map((item) => `| @${item.handle} | https://t.me/${item.handle} | ${item.detail} |`),
    );
  }
  if (notbot.length > 0) {
    lines.push(
      '',
      `### Не боты (${notbot.length}) — каталог принимает только ботов`,
      '',
      '| Хендл | Ссылка | Тип |',
      '| --- | --- | --- |',
      ...notbot.map((item) => `| @${item.handle} | https://t.me/${item.handle} | ${item.detail} |`),
    );
  }
  if (unreachable.length > 0) {
    lines.push(
      '',
      `### Не удалось проверить (${unreachable.length}) — нужен ручной взгляд, а не удаление`,
      '',
      ...unreachable.map((item) => `- @${item.handle}: ${item.detail}`),
    );
  }
  lines.push(
    '',
    'Это автоматический отчёт (еженедельный). Проверьте ботов вручную: если бот действительно мёртв — удалите запись из `data/bots.json` и выполните `npm run fix`.',
  );
  return `${lines.join('\n')}\n`;
}

function writeReport(text, args) {
  const outIndex = args.indexOf('--out');
  if (outIndex !== -1 && args[outIndex + 1]) {
    writeFileSync(args[outIndex + 1], text, 'utf8');
  } else {
    process.stdout.write(text);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const bots = loadBots();

  if (!isWellFormed(bots)) {
    console.error('Ошибка: в data/bots.json есть записи без строкового поля "handle" — запускайте npm run validate для деталей.');
    process.exit(1);
  }

  // Без валидации формата linkcheck ходил бы на t.me/ (пустой хендл),
  // t.me/a_bot?start=ref (параметр утекал бы в URL) и т.п.
  const badHandle = bots.map(handleFormatProblem).find((problem) => problem !== null);
  if (badHandle !== undefined) {
    console.error(`Ошибка: в data/bots.json ${badHandle} — запускайте npm run validate.`);
    process.exit(1);
  }

  const seen = new Set();
  for (const bot of bots) {
    const key = bot.handle.toLowerCase();
    if (seen.has(key)) {
      console.error(
        `Ошибка: дубликат хендла "@${bot.handle}" (без учёта регистра) — запустите npm run validate.`,
      );
      process.exit(1);
    }
    seen.add(key);
  }

  const canary = await checkCanary();
  if (!canary.ok) {
    const message = `Самопроверка метода не пройдена: ${canary.detail}.`;
    console.error(`Ошибка метода: ${message}`);
    console.error('Разметка t.me, вероятно, изменилась — результаты проверки были бы недостоверны. Проверьте метод вручную.');
    writeReport(
      `## Автопроверка ссылок: сбой метода\n\n${message}\nРазметка t.me, вероятно, изменилась — список ботов не проверялся, доверять прошлым результатам нельзя.\n`,
      args,
    );
    process.exit(1);
  }

  let results;
  try {
    results = await checkAll(bots);
  } catch (error) {
    console.error(`Ошибка: Сбой метода в середине прогона: ${error.message}`);
    console.error('Часть результатов могла быть получена до сбоя, но они НЕ сохранены — данные не тронуты.');
    writeReport(
      `## Автопроверка ссылок: сбой метода\n\nСбой метода в середине прогона: ${error.message}\nПрогон остановлен — t.me ограничил частоту запросов. Данные каталога не изменены; повторите прогон позже.\n`,
      args,
    );
    process.exit(1);
  }

  const dead = results.filter((item) => item.status === 'dead');
  const notbot = results.filter((item) => item.status === 'notbot');
  const unreachable = results.filter((item) => item.status === 'unreachable');
  const report = renderReport(results, new Date().toISOString().slice(0, 10));
  writeReport(report, args);

  if (args.includes('--stamp-verified') && dead.length === 0 && notbot.length === 0) {
    const checkedMonth = new Date().toISOString().slice(0, 7);
    const { bots: stamped, changed } = applyVerified(bots, results, checkedMonth);
    if (changed > 0) {
      writeFileSync(DATA_PATH, serializeBots(sortBots(stamped)), 'utf8');
      console.log(`verified: обновлено ${changed} записей (${checkedMonth}) — пересобираю README...`);
      execFileSync(process.execPath, [fileURLToPath(new URL('./generate-readme.mjs', import.meta.url))], { stdio: 'inherit' });
      console.log(`verified: data/bots.json и README обновлены (${changed} записей, ${checkedMonth}).`);
    } else {
      console.log(`verified: изменений нет — у всех живых ботов уже стоит ${checkedMonth}.`);
    }
  }

  console.log(`Итог: проверено ${results.length}, мёртвых: ${dead.length}, не-ботов: ${notbot.length}, недоступных: ${unreachable.length}.`);
  if ((dead.length > 0 || notbot.length > 0) && !args.includes('--no-fail')) {
    process.exitCode = 1;
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  await main();
}
