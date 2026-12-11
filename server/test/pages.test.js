import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';

test('Pages: код, список ЖК и рейтинг публикуются, сделки и КВ — нет (и удаляются), фото и фиды карты не трогаются, из карты вырезана комиссия', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'assistant-pages-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const path of ['tools', '.pages/.git', 'bin']) mkdirSync(join(dir, path), { recursive: true });
  writeFileSync(join(dir, '.pages/.git/HEAD'), 'ref');
  copyFileSync(new URL('../../tools/pages.sh', import.meta.url), join(dir, 'tools/pages.sh'));
  // Настоящий rsync, но git подменён: проверяем выгрузку без коммита и сетевой публикации.
  writeFileSync(join(dir, 'bin/git'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const files = ['index.html', 'legacy/assets/erz-fixture.js', 'legacy/assets/index-fixture.js', 'modules/karta/data/fixture.json'];
  const media = ['feeds', 'gal', 'img', 'media'].map((folder) => `modules/karta/${folder}/fixture.json`);
  const secret = ['legacy/assets/deals-fixture.js', 'legacy/assets/rewards-fixture.js'];
  for (const base of ['app', '.pages']) for (const path of [...files, ...media, ...secret]) {
    const file = join(dir, base, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, base === 'app' ? 'fresh' : 'outdated copy');
  }
  writeFileSync(join(dir, '.pages/obsolete.txt'), 'stale');
  writeFileSync(join(dir, 'app/modules/karta/data/karta.json'), JSON.stringify({ items: [{ i: 1, fee: 3, kvNote: 'кв', url: 'https://msk.trendagent.ru/x', name: 'ЖК' }] }));
  const result = spawnSync('sh', [join(dir, 'tools/pages.sh')], {
    env: { ...process.env, PATH: join(dir, 'bin') + ':' + process.env.PATH }, encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr);
  for (const path of files) assert.equal(readFileSync(join(dir, '.pages', path), 'utf8'), 'fresh', path);
  for (const path of media) assert.equal(readFileSync(join(dir, '.pages', path), 'utf8'), 'outdated copy', path); // уже выложенное остаётся
  for (const path of secret) assert.equal(existsSync(join(dir, '.pages', path)), false, path);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, '.pages/modules/karta/data/karta.json'), 'utf8')), { items: [{ i: 1, name: 'ЖК' }] });
  assert.equal(existsSync(join(dir, '.pages/obsolete.txt')), false);
  assert.equal(readFileSync(join(dir, '.pages/.git/HEAD'), 'utf8'), 'ref'); // репозиторий демо не задет
  assert.equal(readFileSync(join(dir, '.pages/404.html'), 'utf8'), 'fresh');
});
