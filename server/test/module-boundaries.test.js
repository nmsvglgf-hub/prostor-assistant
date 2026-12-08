// Границы функций: общий слой доступен всем, реализации соседних функций не импортируются.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const app = new URL('../../app/', import.meta.url);
const server = new URL('../src/', import.meta.url);
const text = (url) => readFileSync(url, 'utf8');
const under = (file, dir) => file.href.startsWith(dir.href);
function imports(source) {
  // shortcut: только литеральные ES-импорты/реэкспорты; вычисляемые пути и глобальные скрипты требуют ревью.
  const staticImports = [...source.matchAll(/^\s*(?:import|export)\s+(?:[^;'"`]*?\sfrom\s*)?['"]([^'"]+)['"]/gm)].map((m) => m[1]);
  const dynamicImports = [...source.matchAll(/\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g)].map((m) => m[2]);
  return [...staticImports, ...dynamicImports].filter((s) => s.startsWith('.'));
}
function* jsFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) {
      if (!['data', 'feeds', 'gal', 'img', 'media', 'fonts'].includes(entry.name)) yield* jsFiles(file);
    } else if (entry.name.endsWith('.js') && entry.name !== 'modern-screenshot.js') yield file;
  }
}

test('серверные функции и общие библиотеки не импортируют функции или сборщик обратно', () => {
  const modules = new URL('modules/', server);
  const assembly = ['core.js', 'http.js', 'env.js', 'main.js'].map((f) => new URL(f, server).href);
  const catalog = new URL('core/catalog.js', app).href;
  const shared = ['kit.js', 'crypto.js', 'mail.js', 'backup.js', 'migrations.js'].map((f) => new URL(f, server));
  for (const file of [...jsFiles(modules), ...shared]) {
    for (const specifier of imports(text(file))) {
      const target = new URL(specifier, file);
      assert.ok(!under(target, modules), `${fileURLToPath(file)}: прямой импорт функции ${specifier}; используйте ctx/общий слой`);
      assert.ok(!assembly.includes(target.href), `${fileURLToPath(file)}: обратная зависимость от ${specifier}`);
      assert.ok(under(target, server) || target.href === catalog, `${fileURLToPath(file)}: импорт вне серверного ядра ${specifier}`);
    }
  }
});

test('фронтенд-функции импортируют только собственный модуль и общее ядро', () => {
  const modules = new URL('modules/', app), core = new URL('core/', app);
  for (const entry of readdirSync(modules, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const own = new URL(entry.name + '/', modules);
    for (const file of jsFiles(own)) {
      for (const specifier of imports(text(file))) {
        const target = new URL(specifier, file);
        assert.ok(under(target, own) || under(target, core), `${fileURLToPath(file)}: зависимость вне своей функции/ядра ${specifier}`);
      }
    }
  }
});


test('общие помощники фронтенда не зависят от функциональных экранов', () => {
  const core = new URL('core/', app);
  for (const file of jsFiles(core)) {
    if (file.href === new URL('main.js', core).href) continue; // main — сборщик экранов.
    for (const specifier of imports(text(file))) {
      assert.ok(under(new URL(specifier, file), core), `${fileURLToPath(file)}: общий помощник зависит от ${specifier}`);
    }
  }
});
