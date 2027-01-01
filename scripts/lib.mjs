import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const README_PATH = path.join(ROOT, 'README.md');
export const README_EN_PATH = path.join(ROOT, 'README_EN.md');
export const DATA_PATH = path.join(ROOT, 'data', 'bots.json');

export const START = '<!-- BOTS:START -->';
export const END = '<!-- BOTS:END -->';
export const BADGE = /(updated-)(\d{4})\.(\d{2})(-brightgreen)/;
export const BADGE_G = /(updated-)(\d{4})\.(\d{2})(-brightgreen)/g;
export const STAMP_RE = /^\d{4}\.(0[1-9]|1[0-2])$/;

export function extractBadgeStamp(text) {
  const badge = String(text).match(BADGE);
  return badge ? `${badge[2]}.${badge[3]}` : null;
}

export function replaceBadgeStamp(text, stamp) {
  return String(text).replace(BADGE_G, (match, prefix, year, month, suffix) => `${prefix}${stamp}${suffix}`);
}

export const HANDLE_RE = /^[A-Za-z0-9_]{5,32}$/;
export const VERIFIED_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const REF_LINK_RE =
  /(https?:\/\/(?:www\.)?t\.me\/[^\s)\]]*[?#][^\s)\]]*)|(https?:\/\/(?:www\.)?telegram\.me\/[^\s)\]]*[?#][^\s)\]]*)|(https?:\/\/telegram\.dog\/[^\s)\]]*[?#][^\s)\]]*)|(tg:\/\/(?!join\?invite=)[^\s)\]]*\?[^\s)\]]*)/i;

/**
 * Хендлы, которые нельзя пускать в сгенерированные URL/таблицу: не строка,
 * пустая строка или не подходит под формат username Telegram. Возвращает
 * текст проблемы для сообщения об ошибке (или null, если запись корректна).
 */
export function handleFormatProblem(bot) {
  if (bot === null || typeof bot !== 'object' || Array.isArray(bot)) return 'запись должна быть объектом';
  if (typeof bot.handle !== 'string') return 'поле handle должно быть строкой';
  if (!HANDLE_RE.test(bot.handle)) return `некорректный handle ${JSON.stringify(bot.handle)}`;
  return null;
}

export function loadBots() {
  let data;
  try {
    data = JSON.parse(readFileSync(DATA_PATH, 'utf8'));
  } catch (error) {
    throw new Error(`не удалось прочитать data/bots.json: ${error.message}`);
  }
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('data/bots.json должен быть непустым массивом объектов вида { "handle": "..." }');
  }
  return data;
}

function handleOf(bot) {
  if (bot === null || typeof bot !== 'object') return '';
  return typeof bot.handle === 'string' ? bot.handle : '';
}

export function compareBots(a, b) {
  const left = handleOf(a).toLowerCase();
  const right = handleOf(b).toLowerCase();
  if (left !== right) return left < right ? -1 : 1;
  const rawLeft = handleOf(a);
  const rawRight = handleOf(b);
  if (rawLeft === rawRight) return 0;
  return rawLeft < rawRight ? -1 : 1;
}

export function sortBots(bots) {
  return [...bots].sort(compareBots);
}

export function serializeBots(bots) {
  const lines = bots.map((bot) => {
    if (bot === null || typeof bot !== 'object' || Array.isArray(bot)) {
      return `  ${JSON.stringify(bot)}`;
    }
    const order = ['handle', 'verified', ...Object.keys(bot).filter((key) => key !== 'handle' && key !== 'verified')];
    const fields = order
      .filter((key) => key in bot && bot[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}: ${JSON.stringify(bot[key])}`);
    return `  { ${fields.join(', ')} }`;
  });
  return `[\n${lines.join(',\n')}\n]\n`;
}

export function extractOgTitle(html) {
  const match = String(html).match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']*)["']/i);
  return match ? match[1].trim() : '';
}

export function isMissingBotPage(html, handle) {
  const expected = `telegram: contact @${String(handle).toLowerCase()}`;
  return extractOgTitle(html).toLowerCase() === expected;
}

export function isTmeMarkupUnrecognized(html) {
  const ogTitle = extractOgTitle(html);
  if (!ogTitle) return true;
  const match = String(html).match(/<meta[^>]*property=["']og:description["'][^>]*content=["']([^"']*)["']/i);
  if (!match) return true;
  return match[1].trim() === '';
}

export function tmeEntityType(html, handle) {
  const source = String(html);
  const extra = source.match(/tgme_page_extra[^>]*>([^<]*)</)?.[1]?.trim() ?? '';
  if (!extra) return null;
  const ownHandle = extra.replace(/^@/, '').toLowerCase() === String(handle).toLowerCase();
  if (ownHandle) {
    // Личный аккаунт, в отличие от бота, на t.me показывает своё @имя в
    // tgme_page_extra, но кнопку «Send Message», а не «Start Bot». Без этой
    // проверки такой аккаунт принимался за бота и получал verified.
    // Описание «You can contact @… right away.» у обоих типов одинаковое,
    // поэтому ориентируемся только на подпись кнопки.
    const actionLabel = source.match(/tgme_action_button[^>]*>([^<]*)</)?.[1]?.trim() ?? '';
    if (/send message/i.test(actionLabel)) return 'user';
    return 'bot';
  }
  if (/subscribers?\b/i.test(extra)) return 'channel';
  if (/members?\b/i.test(extra)) return 'group';
  if (/^bot$/i.test(extra) || /^бот$/i.test(extra)) return 'bot';
  return null;
}

export function isWellFormed(bots) {
  return bots.every(
    (bot) => bot !== null && typeof bot === 'object' && !Array.isArray(bot) && typeof bot.handle === 'string',
  );
}

function formatBotTable(bots, { handleHeader, verifiedHeader, linkHeader }) {
  const withVerified = bots.some((bot) => typeof bot.verified === 'string');
  const rows = bots.map((bot, index) => {
    const link = `[t.me/${bot.handle}](https://t.me/${bot.handle})`;
    if (!withVerified) return `| ${index + 1} | @${bot.handle} | ${link} |`;
    const verified = typeof bot.verified === 'string' ? bot.verified : '—';
    return `| ${index + 1} | @${bot.handle} | ${verified} | ${link} |`;
  });
  const header = withVerified
    ? `| # | ${handleHeader} | ${verifiedHeader} | ${linkHeader} |`
    : `| # | ${handleHeader} | ${linkHeader} |`;
  const separator = withVerified ? '| --- | --- | --- | --- |' : '| --- | --- | --- |';
  return [header, separator, ...rows].join('\n');
}

export function buildTable(bots) {
  return formatBotTable(bots, { handleHeader: 'Бот', verifiedHeader: 'Проверено', linkHeader: 'Ссылка' });
}

export function buildTableEn(bots) {
  return formatBotTable(bots, { handleHeader: 'Bot', verifiedHeader: 'Verified', linkHeader: 'Link' });
}

function findRegion(source) {
  const startIndex = source.indexOf(START);
  const endIndex = source.indexOf(END);
  if (startIndex === -1 || endIndex === -1 || endIndex < startIndex) return null;
  return { regionStart: startIndex + START.length, regionEnd: endIndex };
}

export function renderUpdatedReadme(source, bots, date = new Date()) {
  const region = findRegion(source);
  if (!region) {
    throw new Error('в README.md не найдены маркеры <!-- BOTS:START --> / <!-- BOTS:END -->');
  }
  const newRegion = `\n${buildTable(bots)}\n`;
  const oldRegion = source.slice(region.regionStart, region.regionEnd);
  if (oldRegion === newRegion) {
    return { updated: source, changed: false };
  }
  let updated = source.slice(0, region.regionStart) + newRegion + source.slice(region.regionEnd);
  const stamp = `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}`;
  updated = replaceBadgeStamp(updated, stamp);
  return { updated, changed: true };
}

export function botsRoundFloor(bots) {
  return `${Math.max(100, Math.floor(bots.length / 100) * 100)}+`;
}

const EN_COUNT_RES = [/\b\d+\+\s+bots\b/gi, /\b\d+\+\s+VPN\s+bots\b/gi];

export function renderUpdatedReadmeEn(source, bots, stamp, present = true) {
  if (!present) return { updated: source, changed: false };
  if (!STAMP_RE.test(stamp)) {
    throw new Error(`штамп для README_EN.md должен быть строкой «YYYY.MM», получено: ${JSON.stringify(stamp)}`);
  }
  const rough = botsRoundFloor(bots);
  let updated = replaceBadgeStamp(source, stamp);
  updated = EN_COUNT_RES.reduce((text, re) => text.replace(re, (m) => m.replace(/\d+\+/, rough)), updated);
  const region = findRegion(updated);
  if (region) {
    const newRegion = `\n${buildTableEn(bots)}\n`;
    updated = updated.slice(0, region.regionStart) + newRegion + updated.slice(region.regionEnd);
  }
  return { updated, changed: updated !== source };
}

export function collectProblems(bots, readmeText) {
  const problems = [];
  const seen = new Map();
  let wellFormed = true;

  bots.forEach((bot, index) => {
    const position = `bots[${index}]`;
    if (typeof bot !== 'object' || bot === null || Array.isArray(bot)) {
      problems.push(`${position}: запись должна быть объектом вида { "handle": "..." }`);
      wellFormed = false;
      return;
    }
    const extraKeys = Object.keys(bot).filter((key) => key !== 'handle' && key !== 'verified');
    if (extraKeys.length > 0) {
      problems.push(`${position}: неизвестные поля: ${extraKeys.join(', ')} (допустимы только "handle" и "verified")`);
      wellFormed = false;
    }
    if (bot.verified !== undefined && (typeof bot.verified !== 'string' || !VERIFIED_RE.test(bot.verified))) {
      problems.push(`${position}: поле "verified" должно быть строкой формата YYYY-MM (например, "2026-10")`);
    }
    if (typeof bot.handle !== 'string') {
      problems.push(`${position}: поле "handle" обязательно и должно быть строкой`);
      wellFormed = false;
      return;
    }
    if (!HANDLE_RE.test(bot.handle)) {
      problems.push(
        `${position}: хендл "@${bot.handle}" не похож на username Telegram (5-32 символа: A-Z, a-z, 0-9, _)`,
      );
    }
    const key = bot.handle.toLowerCase();
    if (seen.has(key)) {
      problems.push(`${position}: дубликат "@${bot.handle}" (уже есть запись №${seen.get(key)})`);
    } else {
      seen.set(key, index + 1);
    }
  });

  if (wellFormed) {
    const sorted = sortBots(bots);
    const outOfOrder = bots.findIndex((bot, index) => bot !== sorted[index]);
    if (outOfOrder !== -1) {
      problems.push(
        `список не отсортирован по алфавиту: на позиции №${outOfOrder + 1} стоит "@${bots[outOfOrder].handle}", ` +
          `ожидается "@${sorted[outOfOrder].handle}". Запустите: npm run fix`,
      );
    }
  }

  const refLink = readmeText.match(REF_LINK_RE);
  if (refLink) {
    problems.push(`в README.md найдена ссылка с параметрами (реферальные и трекинговые запрещены): ${refLink[0]}`);
  }

  const startCount = countOccurrences(readmeText, START);
  const endCount = countOccurrences(readmeText, END);
  if (startCount > 0 || endCount > 0) {
    if (startCount !== 1 || endCount !== 1) {
      problems.push(
        `в README.md должно быть ровно по одному маркеру ${START} и ${END}, ` +
          `найдено: START=${startCount}, END=${endCount}. Удалите лишний блок таблицы, ` +
          `вставленный вручную, — таблица генерируется между единственной парой маркеров.`,
      );
    } else if (readmeText.indexOf(END) < readmeText.indexOf(START)) {
      problems.push(`в README.md маркер ${END} стоит раньше ${START} — проверьте порядок маркеров.`);
    }
  }

  return problems;
}

function countOccurrences(text, marker) {
  let count = 0;
  let position = 0;
  for (;;) {
    const found = text.indexOf(marker, position);
    if (found === -1) return count;
    count += 1;
    position = found + marker.length;
  }
}

export function applyVerified(bots, results, checkedAt) {
  if (typeof checkedAt !== 'string' || !VERIFIED_RE.test(checkedAt)) {
    throw new Error(`applyVerified: checkedAt должен быть строкой «YYYY-MM», получено: ${JSON.stringify(checkedAt)}`);
  }
  const byHandle = new Map();
  for (const item of results) {
    byHandle.set(String(item.handle).toLowerCase(), item.status);
  }
  let changed = 0;
  const updated = bots.map((bot) => {
    const status = byHandle.get(bot.handle.toLowerCase());
    if (status === undefined) return bot;
    if (status === 'ok') {
      if (bot.verified !== undefined && bot.verified >= checkedAt) return bot;
      changed += 1;
      return { ...bot, verified: checkedAt };
    }
    if (status === 'dead' || status === 'notbot') {
      if (bot.verified === undefined) return bot;
      changed += 1;
      const copy = { ...bot };
      delete copy.verified;
      return copy;
    }
    return bot;
  });
  return { bots: updated, changed };
}
