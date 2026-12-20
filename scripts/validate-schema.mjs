// Проверяет data/bots.json против schema/bots.schema.json.
// Поддерживаемый профиль JSON Schema: type, required, additionalProperties, pattern,
// minItems, minimum, items, properties, title, description, examples, $schema, $id, _meta.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_PATH = process.env.BOTS_DATA_PATH ?? path.join(ROOT, 'data', 'bots.json');
const SCHEMA_PATH = process.env.BOTS_SCHEMA_PATH ?? path.join(ROOT, 'schema', 'bots.schema.json');

const SUPPORTED = new Set([
  'type',
  'required',
  'additionalProperties',
  'pattern',
  'minItems',
  'minimum',
  'items',
  'properties',
  'title',
  'description',
  'examples',
  '$schema',
  '$id',
  '_meta',
]);

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function isSchemaNode(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateNode(node, schema, pathLabel, errors) {
  if (schema.type) {
    const expected = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actual = typeOf(node);
    const typeOk = expected.some((t) => {
      if (t === 'integer') return actual === 'number' && Number.isInteger(node);
      if (t === 'number') return actual === 'number';
      return t === actual;
    });
    if (!typeOk) {
      errors.push(`${pathLabel}: ожидается тип ${expected.join('|')}, получен ${actual}`);
      return;
    }
  }
  if (Array.isArray(node) && schema.minItems !== undefined && node.length < schema.minItems) {
    errors.push(`${pathLabel}: минимум ${schema.minItems} элемент(ов), получено ${node.length}`);
  }
  if (Array.isArray(node) && schema.items) {
    node.forEach((item, index) => {
      validateNode(item, schema.items, `${pathLabel}[${index}]`, errors);
    });
  }
  if (schema.pattern !== undefined && typeof node === 'string' && !new RegExp(schema.pattern).test(node)) {
    errors.push(`${pathLabel}: значение ${JSON.stringify(node)} не подходит под шаблон ${schema.pattern}`);
  }
  if (!isSchemaNode(node)) return;
  for (const key of schema.required ?? []) {
    if (!(key in node)) {
      errors.push(`${pathLabel}: отсутствует обязательное поле "${key}"`);
    }
  }
  if (schema.additionalProperties === false) {
    const allowed = schema.properties ? Object.keys(schema.properties) : [];
    for (const key of Object.keys(node)) {
      if (!allowed.includes(key)) {
        errors.push(`${pathLabel}: неизвестное поле "${key}" (контракт допускает только: ${allowed.join(', ')})`);
      }
    }
  }
  if (typeof node === 'number' && Number.isFinite(node) && schema.minimum !== undefined && node < schema.minimum) {
    errors.push(`${pathLabel}: минимум ${schema.minimum}, получено ${node}`);
  }
  for (const [key, rule] of Object.entries(schema.properties ?? {})) {
    if (!isSchemaNode(rule)) continue;
    if (!(key in node)) continue;
    validateNode(node[key], rule, `${pathLabel}.${key}`, errors);
  }
  if (schema.additionalProperties && isSchemaNode(schema.additionalProperties)) {
    const allowed = new Set(Object.keys(schema.properties ?? {}));
    for (const [key, value] of Object.entries(node)) {
      if (allowed.has(key)) continue;
      validateNode(value, schema.additionalProperties, `${pathLabel}.${key}`, errors);
    }
  }
}

function assertSchemaProfile(schema, errors) {
  const walk = (node, label) => {
    if (!isSchemaNode(node)) return;
    for (const key of Object.keys(node)) {
      if (key === 'properties') {
        for (const [name, sub] of Object.entries(node.properties)) {
          if (!isSchemaNode(sub)) continue;
          walk(sub, `${label}.properties.${name}`);
        }
        continue;
      }
      if (key === 'items') {
        walk(node.items, `${label}.items`);
        continue;
      }
      if (key === 'examples' || key === '_meta') continue;
      if (!SUPPORTED.has(key)) {
        errors.push(`схема ${label}: валидатор не поддерживает ключ "${key}" — расширьте SUPPORTED или уберите из схемы`);
      }
    }
  };
  walk(schema, 'root');
}

export function validateSchemaFiles(dataPath = DATA_PATH, schemaPath = SCHEMA_PATH) {
  const errors = [];
  let data;
  let schema;
  try {
    data = JSON.parse(readFileSync(dataPath, 'utf8'));
  } catch (error) {
    return { errors: [`не удалось прочитать ${dataPath}: ${error.message}`] };
  }
  try {
    schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
  } catch (error) {
    return { errors: [`не удалось прочитать ${schemaPath}: ${error.message}`] };
  }

  assertSchemaProfile(schema, errors);
  if (errors.length > 0) return { errors };

  validateNode(data, schema, dataPath, errors);
  return { errors };
}

export function checkAgainstSchema(data, schema) {
  const errors = [];
  if (!isSchemaNode(schema)) return { errors: ['схема должна быть объектом'] };
  assertSchemaProfile(schema, errors);
  if (errors.length > 0) return { errors };
  validateNode(data, schema, 'data', errors);
  return { errors };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { errors } = validateSchemaFiles();
  if (errors.length > 0) {
    console.error(`Схема не пройдена — ${errors.length} проблем(ы):`);
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  if (!process.argv.includes('--quiet')) {
    console.log('OK: data/bots.json соответствует контракту schema/bots.schema.json.');
  }
}
