// Проверки устройства проекта: каталог, папки модулей и роли сходятся. Падает, если что-то добавили в одно место и забыли в другом.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { MODULES, PAGES, ROLES, ROLE_IDS, ACCESS_ROLES, DEFAULT_ACCESS, LEGACY_ROLES } from '../../app/core/catalog.js';
import { createCore } from '../src/core.js';
import { sqliteDb } from '../src/db/sqlite.js';
import { MIGRATIONS } from '../src/migrations.js';

const modulesDir = new URL('../../app/modules/', import.meta.url);

test('у каждого своего раздела и страницы есть папка; у разделов сборки — нет; лишних папок нет', async () => {
  const own = [...MODULES.filter((m) => !m.legacy).map((m) => m.id), ...PAGES, 'login'];
  for (const id of own) {
    const file = new URL(`${id}/index.js`, modulesDir);
    assert.ok(existsSync(file), `нет app/modules/${id}/index.js`);
    // Модуль экрана — только описание: без document/window на верхнем уровне, поэтому импортируется и здесь
    const mod = (await import(file)).default;
    assert.equal(mod.id, id, `id в app/modules/${id} не совпадает с папкой`);
    assert.equal(typeof mod.render, 'function');
  }
  for (const m of MODULES.filter((x) => x.legacy)) assert.ok(!existsSync(new URL(m.id, modulesDir)), `раздел сборки ${m.id} с отдельной папкой — уберите legacy в каталоге или папку`);
  for (const dir of readdirSync(modulesDir)) assert.ok(own.includes(dir), `папка app/modules/${dir} не описана в каталоге`);
});

test('роли описаны полностью, стартовые галочки ссылаются только на существующие разделы и роли', () => {
  const ids = MODULES.map((m) => m.id);
  for (const r of ROLE_IDS) {
    assert.ok(ROLES[r].title, `у роли ${r} нет названия`);
    assert.ok(LEGACY_ROLES[ROLES[r].legacy], `у роли ${r} неизвестная роль сборки ${ROLES[r].legacy}`);
  }
  assert.ok(ACCESS_ROLES.length && ACCESS_ROLES.every((r) => !ROLES[r].seesAll));
  for (const [r, mods] of Object.entries(DEFAULT_ACCESS)) {
    assert.ok(ACCESS_ROLES.includes(r), `стартовые галочки для роли ${r}, которая галочками не настраивается`);
    for (const m of mods) assert.ok(ids.includes(m), `стартовые галочки: нет раздела ${m}`);
  }
});

test('ядро: у методов модулей нет одинаковых имён, адреса API не повторяются, база доводится до последней версии', async () => {
  const db = new DatabaseSync(':memory:');
  const core = await createCore({ db: sqliteDb(db), dataKey: randomBytes(32).toString('base64'), mail: async () => {} });
  const keys = core.routes.map((r) => `${r.method} ${r.path}`);
  assert.equal(new Set(keys).size, keys.length, 'один адрес объявлен в двух модулях');
  for (const r of core.routes) assert.equal(typeof r.run, 'function', `${r.method} ${r.path} без обработчика`);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
});

test('у каждого кода ошибки сервера есть понятный текст в интерфейсе', async () => {
  const { ERRORS } = await import('../../app/core/ui.js');
  // Все файлы ядра, включая модули, которые появятся позже
  const src = ['http.js', 'core.js', ...readdirSync(new URL('../src/modules/', import.meta.url)).map((f) => `modules/${f}`)]
    .map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')).join('\n');
  const codes = [...new Set([...src.matchAll(/CoreError\('([a-z_]+)'/g)].map((m) => m[1]))];
  assert.ok(codes.length > 10);
  for (const c of codes) assert.ok(ERRORS[c], `нет текста для ошибки ${c} в app/core/ui.js`);
});

test('подпись клика без личных данных: телефон и почта — только тип, цифры скрыты', async () => {
  const { maskLabel } = await import('../../app/core/ui.js');
  assert.equal(maskLabel('+7 900 111-22-33', 'tel:+79001112233'), 'звонок');
  assert.equal(maskLabel('ivanov@prostor.ru', 'mailto:ivanov@prostor.ru'), 'письмо');
  assert.equal(maskLabel('  Бриф   №1234 от 03.12 '), 'Бриф №#### от ##.##');
  assert.equal(maskLabel('x'.repeat(100)).length, 80);
});

test('дизайн cube CRM: тема подключена в оболочке и встраивается в окна, шрифты из неё на месте', () => {
  const app = new URL('../../app/', import.meta.url);
  const css = readFileSync(new URL('core/cube-theme.css', app), 'utf8');
  assert.match(readFileSync(new URL('index.html', app), 'utf8'), /href="\/core\/cube-theme\.css"/);
  assert.match(readFileSync(new URL('core/drops.js', app), 'utf8'), /'\/core\/cube-theme\.css'/);
  const fonts = [...css.matchAll(/url\("\.\.\/(assets\/fonts\/[^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(fonts.length >= 6);
  for (const f of fonts) assert.ok(existsSync(new URL(f, app)), `нет app/${f}`);
});
