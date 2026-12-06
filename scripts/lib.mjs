// Общие утилиты для скриптов каталога: пути, чтение данных, сортировка,
// сериализация, сборка таблицы, проверки и обновление README,
// снапшоты живости (liveness) и статистика выживаемости.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const README_PATH = path.join(ROOT, 'README.md');
export const README_EN_PATH = path.join(ROOT, 'README_EN.md');
export const DATA_PATH = path.join(ROOT, 'data', 'bots.json');
export const LIVENESS_DIR = path.join(ROOT, 'data', 'liveness');

export const START = '<!-- BOTS:START -->';
export const END = '<!-- BOTS:END -->';
export const BADGE = /(updated-)(\d{4})\.(\d{2})(-brightgreen)/;
export const BADGE_G = /(updated-)(\d{4})\.(\d{2})(-brightgreen)/g;
export const STAMP_RE = /^\d{4}\.(0[1-9]|1[0-2])$/;

// Штамп «YYYY.MM» из бейджа updated в тексте; null, если бейджа нет.
export function extractBadgeStamp(text) {
  const badge = String(text).match(BADGE);
  return badge ? `${badge[2]}.${badge[3]}` : null;
}

// Заменяет штамп у всех бейджей updated в тексте, а не только у первого.
export function replaceBadgeStamp(text, stamp) {
  return String(text).replace(BADGE_G, (match, prefix, year, month, suffix) => `${prefix}${stamp}${suffix}`);
}

export const HANDLE_RE = /^[A-Za-z0-9_]{5,32}$/;
export const VERIFIED_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
// Реферальные/трекинговые ссылки: ловим все схемы и домены Telegram.
// T10 (раунды 12-13): старая регулярка пропускала tg://resolve?...,
// telegram.me (старый домен) и #fragment. Каждый проверен — не ловился.
// tg://join?invite= — легитимная инвайт-ссылка, НЕ реферальная (проверено тестом).
export const REF_LINK_RE = /(https?:\/\/t\.me\/[^\s)\]]*[?#][^\s)\]]*)|(https?:\/\/telegram\.me\/[^\s)\]]*[?#][^\s)\]]*)|(tg:\/\/(?!join\?invite=)[^\s)\]]*\?[^\s)\]]*)/;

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

// Строгое правило сортировки: по хендлу без учёта регистра, при равенстве — по исходному написанию.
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

// Канонический формат файла: один объект в строку. Порядок ключей нормализуется:
// handle первым (обязательное поле схемы), verified вторым, остальные (невалидные
// для контракта, но сериализатор не должен терять данные) — в исходном порядке.
// Без нормализации перевёрнутая запись из чужого PR проходила validate и
// порождала вторую «каноническую» форму файла — вечный git-шум при npm run fix.
// Ключи со значением undefined пропускаются: JSON.stringify(undefined) — это
// буквально "undefined", невалидный JSON (ловится тестом round-trip).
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

// og:title со страницы t.me/<handle> ("BotFather" у живых, "Telegram: Contact @x" у мёртвых).
export function extractOgTitle(html) {
  const match = String(html).match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']*)["']/i);
  return match ? match[1].trim() : '';
}

// Страница t.me/<handle> принадлежит несуществующему юзернейму, если og:title имеет вид
// "Telegram: Contact @handle" — точное сравнение (без учёта регистра) с запрошенным хендлом.
export function isMissingBotPage(html, handle) {
  const expected = `telegram: contact @${String(handle).toLowerCase()}`;
  return extractOgTitle(html).toLowerCase() === expected;
}

// true, когда разметка t.me изменилась и метод проверки перестал быть надёжным.
// Ожидаем от текущей разметки t.me у живого хендла: есть og:title и непустой og:description.
// Канарейка в check-links.mjs вызывает это для заведомо живой страницы; заглушка
// несуществующего хендла проверяется отдельно через isMissingBotPage.
export function isTmeMarkupUnrecognized(html) {
  const ogTitle = extractOgTitle(html);
  if (!ogTitle) return true;
  const match = String(html).match(/<meta[^>]*property=["']og:description["'][^>]*content=["']([^"']*)["']/i);
  if (!match) return true;
  return match[1].trim() === '';
}

// W2 (раунд 15): тип t.me-сущности по разметке. Каталог называется «боты»,
// но linkcheck не отличал ботов от каналов/групп — GuardianVPN и
// Cheburnet_Bot_VPN (каналы) прожили в каталоге недели до ручного скана T14.
// Детектор: tgme_page_extra у бота = «@handle», у канала = «N subscribers»,
// у группы = «N members» (проверено живьём по 287 хендлам в раунде 12).
// Возвращает 'bot' | 'channel' | 'group' | null (не определить).
export function tmeEntityType(html, handle) {
  const extra = String(html).match(/tgme_page_extra[^>]*>([^<]*)</)?.[1]?.trim() ?? '';
  if (!extra) return null;
  // Бот: extra = «@handle» (может быть в нижнем регистре или отличаться падежом — сравниваем без регистра)
  if (extra.replace(/^@/, '').toLowerCase() === String(handle).toLowerCase()) return 'bot';
  // Канал: «831 subscribers», группа: «100 members, 50 online» и вариации
  if (/subscribers?\b/i.test(extra)) return 'channel';
  if (/members?\b/i.test(extra)) return 'group';
  // Некоторые боты показывают в extra «bot» или «бот» (без @handle)
  if (/^bot$/i.test(extra) || /^бот$/i.test(extra)) return 'bot';
  return null; // неизвестный формат — не вето, а сигнал для человека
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
  const header = withVerified ? `| # | ${handleHeader} | ${verifiedHeader} | ${linkHeader} |` : `| # | ${handleHeader} | ${linkHeader} |`;
  const separator = withVerified ? '| --- | --- | --- | --- |' : '| --- | --- | --- |';
  return [header, separator, ...rows].join('\n');
}

// Таблица README: нумерация и ссылки собираются только из хендла — реферальных параметров не бывает.
// Колонка «Проверено» появляется, когда хотя бы у одной записи заполнено поле "verified".
export function buildTable(bots) {
  return formatBotTable(bots, { handleHeader: 'Бот', verifiedHeader: 'Проверено', linkHeader: 'Ссылка' });
}

function findRegion(source) {
  const startIndex = source.indexOf(START);
  const endIndex = source.indexOf(END);
  if (startIndex === -1 || endIndex === -1 || endIndex < startIndex) return null;
  return { regionStart: startIndex + START.length, regionEnd: endIndex };
}
// Общий поиск региона таблицы — используется и русским, и английским рендером.

// Обновляет таблицу между маркерами и бейдж updated-YYYY.MM. Чистая функция, файлы не пишет.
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

// Грубое число ботов для README_EN.md: «200+», «300+» и т.д. (округление вниз до сотни,
// но не меньше «100+» — меньшие каталоги описывать округлением бессмысленно).
export function botsRoundFloor(bots) {
  return `${Math.max(100, Math.floor(bots.length / 100) * 100)}+`;
}

const EN_COUNT_RES = [/\b\d+\+\s+bots\b/gi, /\b\d+\+\s+VPN\s+bots\b/gi];

// Английская таблица каталога: те же данные, что и в buildTable, но заголовки
// колонок на английском. Строится только из хендла и verified — как русская.
export function buildTableEn(bots) {
  return formatBotTable(bots, { handleHeader: 'Bot', verifiedHeader: 'Verified', linkHeader: 'Link' });
}

// Синхронизирует README_EN.md с данными: бейдж updated-YYYY.MM (stamp — значение
// бейджа из основного README, «YYYY.MM»), метки вида «200+ bots» и таблица
// каталога между маркерами BOTS:START/END (аналогично русскому README —
// генерируется из данных, ручные правки перезаписываются).
// Чистая функция, файлы не пишет. Идемпотентна при неизменных данных.
// Если файла нет — возвращает source без изменений.
export function renderUpdatedReadmeEn(source, bots, stamp, present = true) {
  if (!present) return { updated: source, changed: false };
  if (!STAMP_RE.test(stamp)) {
    throw new Error(`штамп для README_EN.md должен быть строкой «YYYY.MM», получено: ${JSON.stringify(stamp)}`);
  }
  const rough = botsRoundFloor(bots);
  let updated = replaceBadgeStamp(source, stamp);
  updated = EN_COUNT_RES.reduce(
    (text, re) => text.replace(re, (m) => m.replace(/\d+\+/, rough)),
    updated,
  );
  // Таблица: если маркеры есть — заменяем содержимое на сгенерированное.
  // Если маркеров нет — это легаси-README_EN без таблицы; молча оставляем как есть
  // (таблицу вставляет единожды тот, кто добавляет маркеры).
  const region = findRegion(updated);
  if (region) {
    const newRegion = `\n${buildTableEn(bots)}\n`;
    updated = updated.slice(0, region.regionStart) + newRegion + updated.slice(region.regionEnd);
  }
  return { updated, changed: updated !== source };
}

// Все проверки data/bots.json и README.md: возвращает список проблем (пустой список = всё хорошо).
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
      problems.push(`${position}: хендл "@${bot.handle}" не похож на username Telegram (5-32 символа: A-Z, a-z, 0-9, _)`);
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

  // Маркеры таблицы: если маркеры в README есть, их должно быть ровно по одному
  // (START и END). Двойные пары раньше проходили валидацию молча, а генератор
  // обновлял только первый блок — второй оставался дубликатом навсегда.
  // Если маркеров нет совсем — молчим: это легаси-контракт вызова с пустым
  // текстом (тесты передают ''), отсутствие маркеров ловит renderUpdatedReadme.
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

// Автопроставление verified по результатам проверки ссылок.
// Чистая функция: возвращает новый массив (и счётчик изменений), исходный не мутирует.
//   - «ok»      → verified = месяц проверки (YYYY-MM), если он НОВЕЕ текущего или поля нет.
//                  Ручную «будущую» отметку (например, 2027-01 при проверке за 2026-10)
//                  автопрогон не понижает — ручные данные важнее автостатуса;
//   - «dead»    → verified снимается (бот не работает — свежесть протухла);
//   - «unreachable» → verified не трогаем (сеть ≠ мёртвый бот).
// checkedAt строго YYYY-MM: невалидный месяц раньше молча попадал бы в данные
// и ловился бы только следующим CI-прогоном (пассивная защита) — теперь
// падает сразу, у источника.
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
      if (bot.verified !== undefined && bot.verified >= checkedAt) return bot; // уже свежее или равно
      changed += 1;
      return { ...bot, verified: checkedAt };
    }
    if (status === 'dead') {
      if (bot.verified === undefined) return bot;
      changed += 1;
      const copy = { ...bot };
      delete copy.verified;
      return copy;
    }
    // notbot — канал или группа, не бот. Каталог принимает только ботов,
    // поэтому verified у не-бота снимается, как у мёртвого (W2, раунд 15).
    if (status === 'notbot') {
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

// ============================== LIVENESS ==============================
// Реестр смертности: linkcheck каждую неделю фиксирует статус всех ботов.
// Снапшоты копятся в data/liveness/YYYY-MM-DD.json, из них считается
// выживаемость, диффы недель и реестр погибших (death registry).

// Снапшот живости из результатов checkAll: { date, total, ok, dead, unreachable, statuses }.
// Чистая функция: только данные, никакой записи на диск.
// Бросает на неизвестном статусе: раньше мусорный статус ('Ok', 'zombie', опечатка
// в будущем коде) проходил молча, и инвариант total === ok+dead+unreachable
// нарушался без единого сообщения (воспроизведено тестом). Громкое падение лучше
// тихой порчи реестра.
// X2 (раунд 16): notbot добавлен после бага раунда 15 — первый же канал
// в каталоге валил ВЕСЬ linkcheck при записи снапшота (throw на не-бате).
// Схема liveness.schema.json расширена синхронно.
const VALID_STATUSES = new Set(['ok', 'dead', 'unreachable', 'notbot']);

export function buildLivenessSnapshot(results, dateISO) {
  const statuses = {};
  let ok = 0;
  let dead = 0;
  let unreachable = 0;
  let notbot = 0;
  for (const item of results) {
    if (!VALID_STATUSES.has(item.status)) {
      throw new Error(
        `buildLivenessSnapshot: неизвестный статус ${JSON.stringify(item.status)} для @${item.handle} ` +
          `(допустимы: ok, dead, unreachable, notbot)`,
      );
    }
    statuses[item.handle] = item.status;
    if (item.status === 'ok') ok += 1;
    else if (item.status === 'dead') dead += 1;
    else if (item.status === 'notbot') notbot += 1;
    else unreachable += 1;
  }
  return {
    date: dateISO,
    total: results.length,
    ok,
    dead,
    unreachable,
    notbot,
    statuses,
  };
}

export function serializeSnapshot(snapshot) {
  // Компактный формат: один хендл — одна строка, легко диффится в git.
  const lines = Object.entries(snapshot.statuses)
    .sort(([a], [b]) => a.toLowerCase().localeCompare(b.toLowerCase()))
    .map(([handle, status]) => `    ${JSON.stringify(handle)}: ${JSON.stringify(status)}`);
  return [
    `{`,
    `  "date": ${JSON.stringify(snapshot.date)},`,
    `  "total": ${snapshot.total},`,
    `  "ok": ${snapshot.ok},`,
    `  "dead": ${snapshot.dead},`,
    `  "unreachable": ${snapshot.unreachable},`,
    `  "notbot": ${snapshot.notbot ?? 0},`,
    `  "statuses": {`,
    ...lines.map((l, i) => (i === lines.length - 1 ? l : `${l},`)),
    `  }`,
    `}`,
    ``,
  ].join('\n');
}

// Все доступные даты снапшотов (сортировка по дате).
export function listSnapshotDates(dir = LIVENESS_DIR) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .map((f) => f.replace(/\.json$/, ''))
    .sort();
}

// Проверка одного снапшота против контракта schema/liveness.schema.json.
// Схема раньше существовала, но никто её не применял («контракт без контролёра»):
// битый снапшот грузился молча. Чистая функция: (объект, схема) → проблемы.
export function livenessProblems(snapshot, schema) {
  if (!schema || typeof schema !== 'object') return ['схема liveness не передана или не объект'];
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return ['снапшот должен быть объектом'];
  }
  const problems = [];
  const req = Array.isArray(schema.required) ? schema.required : [];
  for (const key of req) {
    if (!(key in snapshot)) problems.push(`нет обязательного поля "${key}"`);
  }
  const props = schema.properties ?? {};
  if (schema.additionalProperties === false) {
    const allowed = new Set(Object.keys(props));
    for (const key of Object.keys(snapshot)) {
      if (!allowed.has(key)) problems.push(`неизвестное поле "${key}"`);
    }
  }
  for (const key of ['date', 'total', 'ok', 'dead', 'unreachable', 'notbot']) {
    const rule = props[key];
    if (!rule || snapshot[key] === undefined) continue;
    if (rule.type === 'integer' && !Number.isInteger(snapshot[key])) {
      problems.push(`"${key}" должно быть целым, получено ${JSON.stringify(snapshot[key])}`);
    }
    if (rule.type === 'string' && typeof snapshot[key] !== 'string') {
      problems.push(`"${key}" должно быть строкой, получено ${JSON.stringify(snapshot[key])}`);
    }
    if (rule.minimum !== undefined && typeof snapshot[key] === 'number' && Number.isFinite(snapshot[key]) && snapshot[key] < rule.minimum) {
      problems.push(`"${key}" должно быть >= ${rule.minimum}, получено ${snapshot[key]}`);
    }
    if (rule.pattern && typeof snapshot[key] === 'string' && !new RegExp(rule.pattern).test(snapshot[key])) {
      problems.push(`"${key}" не подходит под шаблон ${rule.pattern}`);
    }
  }
  // Инварианты счётчиков: сумма статусов и размер карты statuses совпадают с total.
  if (
    Number.isInteger(snapshot.total) &&
    Number.isInteger(snapshot.ok) &&
    Number.isInteger(snapshot.dead) &&
    Number.isInteger(snapshot.unreachable) &&
    (snapshot.notbot === undefined || Number.isInteger(snapshot.notbot))
  ) {
    const sum = snapshot.ok + snapshot.dead + snapshot.unreachable + (snapshot.notbot ?? 0);
    if (snapshot.total !== sum) {
      problems.push(`total (${snapshot.total}) не равен сумме счётчиков (${sum})`);
    }
  }
  if (Number.isInteger(snapshot.total) && snapshot.statuses && typeof snapshot.statuses === 'object' && !Array.isArray(snapshot.statuses)) {
    const keysCount = Object.keys(snapshot.statuses).length;
    if (keysCount !== snapshot.total) {
      problems.push(`число записей в statuses (${keysCount}) не совпадает с total (${snapshot.total})`);
    }
  }
  // statuses: ключи — хендлы, значения — только ok|dead|unreachable|notbot
  const statusRule = props.statuses?.additionalProperties;
  if (statusRule?.pattern && snapshot.statuses && typeof snapshot.statuses === 'object') {
    const re = new RegExp(statusRule.pattern);
    for (const [handle, status] of Object.entries(snapshot.statuses)) {
      if (!re.test(status)) problems.push(`statuses["${handle}"] = ${JSON.stringify(status)} — недопустимый статус`);
    }
  }
  return problems;
}

const ISO_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function isValidIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// Валидация data/liveness/seed-deaths.json (формат записей, даты и уникальность хендлов без учёта регистра).
export function collectSeedDeathProblems(seed) {
  if (!seed || typeof seed !== 'object' || Array.isArray(seed)) {
    return ['seed-deaths.json должен быть JSON-объектом'];
  }
  const problems = [];
  const seen = new Map();
  for (const [handle, info] of Object.entries(seed)) {
    if (handle.startsWith('_')) continue;
    if (!HANDLE_RE.test(handle)) {
      problems.push(`seed-deaths["@${handle}"]: некорректный Telegram-хендл`);
    }
    const lower = handle.toLowerCase();
    if (seen.has(lower)) {
      problems.push(`seed-deaths["@${handle}"]: дубликат без учёта регистра с "@${seen.get(lower)}"`);
    } else {
      seen.set(lower, handle);
    }
    if (!info || typeof info !== 'object' || Array.isArray(info)) {
      problems.push(`seed-deaths["@${handle}"]: запись должна быть объектом`);
      continue;
    }
    if (!isValidIsoDate(info.diedOn)) {
      problems.push(`seed-deaths["@${handle}"]: поле diedOn обязательно и должно быть валидной датой YYYY-MM-DD`);
    }
    if (info.firstSeen !== undefined && !isValidIsoDate(info.firstSeen)) {
      problems.push(`seed-deaths["@${handle}"]: поле firstSeen должно быть валидной датой YYYY-MM-DD`);
    }
    if (isValidIsoDate(info.firstSeen) && isValidIsoDate(info.diedOn) && info.firstSeen > info.diedOn) {
      problems.push(`seed-deaths["@${handle}"]: firstSeen (${info.firstSeen}) позже diedOn (${info.diedOn})`);
    }
    if (info.note !== undefined && (typeof info.note !== 'string' || info.note.trim() === '')) {
      problems.push(`seed-deaths["@${handle}"]: поле note должно быть непустой строкой`);
    }
  }
  return problems;
}

export function loadSnapshots(dir = LIVENESS_DIR) {
  const schemaPath = path.join(ROOT, 'schema', 'liveness.schema.json');
  const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
  return listSnapshotDates(dir).map((date) => {
    const file = path.join(dir, `${date}.json`);
    let raw;
    try {
      raw = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      // Раньше наружу летел сырой стек JSON.parse — без имени файла. Для разового
      // «удали битый снапшот» это разница между минутой и секундой диагностики.
      throw new Error(`не удалось прочитать ${path.relative(ROOT, file)}: ${error.message}`);
    }
    if (raw.date !== date) throw new Error(`liveness/${date}.json: поле date (${raw.date}) не совпадает с именем файла`);
    const problems = livenessProblems(raw, schema);
    if (problems.length > 0) {
      throw new Error(`liveness/${date}.json не соответствует контракту: ${problems.join('; ')}`);
    }
    return raw;
  });
}

// Статистика по накопленным снапшотам. Чистая функция от массива снапшотов.
//   - lastStatus: последний известный статус каждого хендла
//   - deaths: хендлы, чей последний статус «dead»
//     diedOn — дата смерти: первое dead-наблюдение ПОСЛЕ последнего ok.
//     (Не «первое dead вообще»: сценарий dead → ok → dead давал diedOn
//     до промежуточного ok — эпитафия врала, бот был жив между. Воспроизведено тестом.)
//   - weekly: агрегаты каждого прогона (ok/dead/unreachable) — НЕ диффы
// Снапшоты сортируются по дате на входе: хронология — инвариант расчётов
// (lastStatus/diedOn считаются «по порядку»). CLI-путь сортирует имена файлов,
// но функция экспортирована — без своей сортировки несортированный массив
// молча менял вердикты: [26(dead), 05(ok)] давал lastStatus=ok и умерший
// выпадал из реестра (воспроизведено тестом).
export function computeLivenessStats(snapshots) {
  const ordered = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));
  // Последний статус каждого хендла по хронологии снапшотов.
  const lastStatus = new Map(); // handle -> { status, date }
  const seenAlive = new Map(); // handle -> первая дата, когда появился (ok/unreachable)
  for (const s of ordered) {
    for (const [handle, status] of Object.entries(s.statuses)) {
      lastStatus.set(handle, { status, date: s.date });
      if (status !== 'dead' && !seenAlive.has(handle)) seenAlive.set(handle, s.date);
    }
  }

  // Погибшие: последний статус dead. diedOn — первое dead после последнего ok
  // (смерть «доказана», если после неё не было ok; до последнего ok смерть
  // могла быть ложной — сеть, ошибка метода — и бот воскресал).
  const deaths = [];
  for (const [handle, last] of lastStatus) {
    if (last.status !== 'dead') continue;
    // Идём по хронологии: после последнего ok/unreachable берём ПЕРВЫЙ dead.
    let lastOkDate = null;
    let diedOn = null;
    for (const s of ordered) {
      const status = s.statuses[handle];
      if (status === undefined) continue;
      if (status === 'ok' || status === 'unreachable') {
        lastOkDate = s.date;
        diedOn = null; // воскрешение обнуляет предыдущую смерть
      }
      if (status === 'dead' && diedOn === null) diedOn = s.date; // первый dead после ok
    }
    deaths.push({
      handle,
      diedOn,
      firstSeen: seenAlive.get(handle) ?? null, // когда впервые наблюдался живым
    });
  }
  deaths.sort((a, b) => a.handle.toLowerCase().localeCompare(b.handle.toLowerCase()));

  const weekly = ordered.map((s) => ({
    date: s.date,
    ok: s.ok,
    dead: s.dead,
    unreachable: s.unreachable,
    notbot: s.notbot ?? 0,
  }));

  return { snapshots: snapshots.length, weekly, deaths, lastStatus };
}

// Markdown-таблица реестра смертности для README/релизов.
// «Жизнь» = от первого наблюдения до смерти; если бот был dead, воскрес и
// умер снова — diedOn указывает на смерть после последнего «ок».
export function renderDeathRegistry(stats) {
  if (stats.deaths.length === 0) {
    return ['| Бот | Жил в каталоге | Умер |', '| --- | --- | --- |', '| _все живы — потерь нет_ | — | — |'].join('\n');
  }
  const rows = stats.deaths.map((d) => {
    const base = `| @${d.handle} | ${d.firstSeen ? d.firstSeen + ' — ' : ''}${d.diedOn} | ${d.diedOn} |`;
    // X4 (раунд 16): note из сида рендерится под таблицей — эпитафия не теряется
    return d.note ? `${base}\n  — ${d.note}` : base;
  });
  return ['| Бот | Жил в каталоге | Умер |', '| --- | --- | --- |', ...rows].join('\n');
}
