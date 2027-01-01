// Генерирует таблицу ботов в README.md из data/bots.json и синхронизирует README_EN.md.
// Запуск: node scripts/generate-readme.mjs [--check]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  README_EN_PATH,
  README_PATH,
  extractBadgeStamp,
  handleFormatProblem,
  isWellFormed,
  loadBots,
  renderUpdatedReadme,
  renderUpdatedReadmeEn,
  sortBots,
} from './lib.mjs';

function fail(message) {
  console.error(`Ошибка: ${message}`);
  process.exit(1);
}

let bots;
try {
  bots = sortBots(loadBots());
} catch (error) {
  fail(error.message);
}

if (!isWellFormed(bots)) {
  fail('в data/bots.json есть записи без строкового поля "handle" — запустите npm run validate, чтобы увидеть детали');
}

// Битый хендл нельзя пускать в генератор: он попадает в таблицу как есть
// (пустой, с `|` или переводом строки) и ломает README. Проверяем до записи.
const badHandle = bots.map(handleFormatProblem).find((problem) => problem !== null);
if (badHandle !== undefined) {
  fail(`в data/bots.json ${badHandle} — файлы README не перезаписаны. Запустите npm run validate.`);
}

const source = readFileSync(README_PATH, 'utf8').replace(/\r\n/g, '\n');

let result;
try {
  result = renderUpdatedReadme(source, bots, new Date());
} catch (error) {
  fail(error.message);
}

const checkMode = process.argv.includes('--check');
const checkFailures = [];

// Бейдж проверяем ДО записи: раньше битый бейдж приводил к тому, что
// README.md уже перезаписывался, а потом скрипт падал с exit 1.
const stamp = extractBadgeStamp(result.updated);
if (!stamp) {
  fail('в README.md не найден или повреждён бейдж updated-YYYY.MM — проверьте строку с бейджем «Updated»');
}

if (result.changed) {
  if (checkMode) {
    checkFailures.push('README.md отличается от data/bots.json. Запустите: npm run fix');
  } else {
    const before = extractBadgeStamp(source);
    const after = stamp;
    if (before && before !== after) {
      console.log(`Бейдж updated: ${before} -> ${after}`);
    }
  }
} else {
  console.log(`OK: README.md актуален (${bots.length} ботов, сортировка по алфавиту).`);
}

const enPresent = existsSync(README_EN_PATH);
const enSource = enPresent ? readFileSync(README_EN_PATH, 'utf8').replace(/\r\n/g, '\n') : '';
const enResult = renderUpdatedReadmeEn(enSource, bots, stamp, enPresent);
if (enResult.changed) {
  if (checkMode) {
    checkFailures.push('README_EN.md не синхронизирован с data/bots.json. Запустите: npm run fix');
  }
}

if (checkMode) {
  if (enPresent && !enResult.changed) console.log('OK: README_EN.md актуален.');
} else {
  if (result.changed) {
    writeFileSync(README_PATH, result.updated, 'utf8');
    console.log(`Готово: таблица перегенерирована и отсортирована по алфавиту (${bots.length} ботов).`);
  }
  if (enResult.changed) {
    writeFileSync(README_EN_PATH, enResult.updated, 'utf8');
    console.log('README_EN.md синхронизирован: бейдж updated и число ботов обновлены.');
  } else if (enPresent) {
    console.log('OK: README_EN.md актуален.');
  }
}

if (checkFailures.length > 0) {
  fail(checkFailures.join(' | '));
}
