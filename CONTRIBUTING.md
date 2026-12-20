# Как помочь проекту

Каталог VPN-ботов для России. Здесь всё, что нужно знать перед первым Pull Request.

## Устройство репозитория

- [`data/bots.json`](data/bots.json) — единственный источник данных; список поддерживается по алфавиту.
- [`schema/bots.schema.json`](schema/bots.schema.json) — JSON Schema (draft 2020-12) для записей каталога.
- [`README.md`](README.md) и [`README_EN.md`](README_EN.md) — таблицы ботов между маркерами `<!-- BOTS:START -->` и `<!-- BOTS:END -->` генерируются из `data/bots.json`; бейдж `updated-YYYY.MM` и счётчик ботов синхронизируются генератором.
- `scripts/lib.mjs` — общие утилиты: чтение, сортировка, сериализация, генерация таблиц.
- `scripts/sort-bots.mjs` — сортирует `data/bots.json` по хендлу без учёта регистра.
- `scripts/generate-readme.mjs` — пересобирает таблицы и бейдж `updated-YYYY.MM` в обоих README.
- `scripts/validate.mjs` — проверяет формат записей, дубликаты, сортировку и отсутствие реферальных ссылок.
- `scripts/validate-schema.mjs` — проверяет `data/bots.json` против `schema/bots.schema.json`.
- `scripts/check-links.mjs` — проверка живости `t.me`-ссылок (`npm run check-links`; `--no-fail` всегда возвращает 0, `--out <file>` пишет отчёт, `--stamp-verified` обновляет `verified`).
- `tests/` — тесты на `node --test`.
- `.github/workflows/validate.yml` — CI на push в `main` и PR: `npm run check`.
- `.github/workflows/autofix.yml` — автосортировка и пересборка README в PR.
- `.github/workflows/linkcheck.yml` — еженедельная проверка ссылок: авто-PR с `verified` и Issue при проблемах.
- `.github/workflows/release.yml` — ежемесячный релиз `vYYYY.MM` с changelog.

> Не редактируйте таблицы в README вручную — генератор перезапишет правки.

## Добавить бота

### Issue

Откройте Issue по шаблону «Новый бот» (метка `new-bot`): хендл, протоколы, оплата, дата проверки.

### Pull Request

1. Убедитесь, что бота нет в `data/bots.json` (хендлы нечувствительны к регистру).
2. Добавьте запись в любое место массива:

   ```json
   { "handle": "example_vpn_bot" }
   ```

3. Выполните (нужен Node.js 20+, зависимостей нет):

   ```bash
   npm run fix
   npm run check
   ```

4. Откройте PR по шаблону: протокол, способ оплаты и дата проверки бота.

## Поле verified

Месяц последней проверки в формате `YYYY-MM`:

```json
{ "handle": "AbdalV2rayBot", "verified": "2026-10" }
```

Автоматически проставляется еженедельным `linkcheck.yml` для живых ботов (`--stamp-verified`) и снимается у мёртвых. В README выводится в колонке «Проверено». Вручную можно указать при личной проверке.

## Проверка ссылок

Workflow `linkcheck.yml` (еженедельно и вручную) обходит все `t.me`-ссылки. Перед стартом «канарейка» проверяет метод на живой странице (`@BotFather`) и несуществующей: при смене разметки t.me проверка падает с ошибкой метода, а не показывает ложное «все живы». После чистого прогона живые боты получают `verified: YYYY-MM`; при найденных проблемах `verified` не обновляется, а Issue «Автопроверка: возможно нерабочие боты» (метка `broken`) обновляется. Изменения попадают в `main` через авто-PR.

Вручную: `npm run check-links` или `npm run check-links:verified`.

## Правила

- **Только боты.** Каналы и группы отклоняются: тип определяется по разметке t.me (`tgme_page_extra`).
- **VPN и прокси, которые реально выдают доступ**: VLESS/Reality, WireGuard, Shadowsocks, Outline, MTProto/socks5. Прочее — по согласованию в PR.
- **Ссылки только `https://t.me/<handle>`** без реферальных, UTM- и `?start=`-параметров.
- **Без дубликатов** (хендлы нечувствительны к регистру).
- **Строго по алфавиту** — порядок задаёт сортировка.
- Хендл: 5–32 символа, `A-Z`, `a-z`, `0–9`, `_`.

## Команды

```bash
npm run fix          # сортировка data/bots.json + пересборка README
npm run sort         # только сортировка
npm run generate     # только пересборка README
npm run validate     # проверки данных и схемы
npm run check        # validate + тесты + актуальность README
npm test             # тесты (node --test)
npm run check-links  # проверка живости ссылок
```

CI прогоняет `npm run check`. Для PR из веток этого репозитория `autofix.yml` сам отсортирует данные и пересоберёт README; для форков запустите `npm run fix` локально.

## Стиль

- README — по-русски, лаконично, без маркетингового шума.
- Порядок ботов всегда алфавитный.
- Экшены в workflow зафиксированы по SHA; dependabot предлагает обновления.
- Node.js 20+ (см. `engines` в `package.json`).
