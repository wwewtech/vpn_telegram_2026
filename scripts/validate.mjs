// Проверяет data/bots.json и README.md/README_EN.md.
import { readFileSync } from 'node:fs';
import { README_EN_PATH, README_PATH, collectProblems, loadBots } from './lib.mjs';

let bots;
try {
  bots = loadBots();
} catch (error) {
  console.error(`Ошибка: ${error.message}`);
  process.exit(1);
}

const problems = [];
for (const [label, filePath] of [
  ['README.md', README_PATH],
  ['README_EN.md', README_EN_PATH],
]) {
  let text;
  try {
    text = readFileSync(filePath, 'utf8');
  } catch (error) {
    if (filePath === README_EN_PATH) continue;
    console.error(`Ошибка: не удалось прочитать ${label}: ${error.message}`);
    process.exit(1);
  }
  for (const problem of collectProblems(bots, text)) {
    problems.push(`${label}: ${problem}`);
  }
}

if (problems.length > 0) {
  console.error(`Проверка не пройдена — ${problems.length} проблем(ы):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

console.log(
  `OK: ${bots.length} ботов — формат корректен, дублей нет, список отсортирован по алфавиту, ссылок с параметрами нет (RU и EN).`,
);
