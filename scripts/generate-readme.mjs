// Генерирует таблицу ботов в README.md из data/bots.json и синхронизирует README_EN.md.
// Запуск: node scripts/generate-readme.mjs [--check]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  README_EN_PATH,
  README_PATH,
  extractBadgeStamp,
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

if (bots.some((bot) => bot.handle === '')) {
  fail('в data/bots.json есть запись с пустым handle — файлы README не перезаписаны. Запустите npm run validate.');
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

if (result.changed) {
  if (checkMode) {
    checkFailures.push('README.md отличается от data/bots.json. Запустите: npm run fix');
  } else {
    const before = extractBadgeStamp(source);
    const after = extractBadgeStamp(result.updated);
    if (before && after && before !== after) {
      console.log(`Бейдж updated: ${before} -> ${after}`);
    }
    writeFileSync(README_PATH, result.updated, 'utf8');
    console.log(`Готово: таблица перегенерирована и отсортирована по алфавиту (${bots.length} ботов).`);
  }
} else {
  console.log(`OK: README.md актуален (${bots.length} ботов, сортировка по алфавиту).`);
}

const stamp = extractBadgeStamp(result.updated);
if (!stamp) {
  fail('в README.md не найден или повреждён бейдж updated-YYYY.MM — проверьте строку с бейджем «Updated»');
}

const enPresent = existsSync(README_EN_PATH);
const enSource = enPresent ? readFileSync(README_EN_PATH, 'utf8').replace(/\r\n/g, '\n') : '';
const enResult = renderUpdatedReadmeEn(enSource, bots, stamp, enPresent);
if (enResult.changed) {
  if (checkMode) {
    checkFailures.push('README_EN.md не синхронизирован с data/bots.json. Запустите: npm run fix');
  } else {
    writeFileSync(README_EN_PATH, enResult.updated, 'utf8');
    console.log('README_EN.md синхронизирован: бейдж updated и число ботов обновлены.');
  }
} else if (enPresent) {
  console.log('OK: README_EN.md актуален.');
}

if (checkFailures.length > 0) {
  fail(checkFailures.join(' | '));
}
