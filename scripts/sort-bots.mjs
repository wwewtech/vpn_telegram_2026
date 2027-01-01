// Сортирует data/bots.json по хендлу без учёта регистра.
import { readFileSync, writeFileSync } from 'node:fs';
import { DATA_PATH, handleFormatProblem, isWellFormed, loadBots, serializeBots, sortBots } from './lib.mjs';

function fail(message) {
  console.error(`Ошибка: ${message}`);
  process.exit(1);
}

let bots;
try {
  bots = loadBots();
} catch (error) {
  fail(error.message);
}

if (!isWellFormed(bots)) {
  fail('в data/bots.json есть записи без строкового поля "handle" — файл не тронут. Запустите npm run validate для деталей.');
}

// Некорректный хендл (пустой, с пробелами, `|` и т.п.) сортировка раньше
// тихо переписывала в начало файла. Проверяем формат до записи.
const badHandle = bots.map(handleFormatProblem).find((problem) => problem !== null);
if (badHandle !== undefined) {
  fail(`в data/bots.json ${badHandle} — файл не тронут. Запустите npm run validate для деталей.`);
}

const sorted = sortBots(bots);
const current = readFileSync(DATA_PATH, 'utf8').replace(/\r\n/g, '\n');
const next = serializeBots(sorted);

if (current === next) {
  console.log(`OK: data/bots.json уже отсортирован по алфавиту (${bots.length} ботов).`);
  process.exit(0);
}

const moved = bots.filter((bot, index) => bot !== sorted[index]).length;
writeFileSync(DATA_PATH, next, 'utf8');
console.log(`data/bots.json отсортирован по алфавиту: ${bots.length} ботов, перемещено записей: ${moved}.`);
