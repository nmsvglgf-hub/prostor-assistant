#!/bin/sh
# Демо на GitHub Pages: папка app/ с данными всех разделов → репозиторий nmsvglgf-hub.github.io.
# Сайт в корне адреса, потому что пути в приложении абсолютные. Без сервера ui.js сам входит в демо-режим.
set -e
cd "$(dirname "$0")/.."
[ -d .pages/.git ] || git clone https://github.com/nmsvglgf-hub/nmsvglgf-hub.github.io.git .pages
# Публичное демо содержит данные разделов (сделки, КВ, список ЖК карты). Фиды, галереи и фото карты
# (сотни МБ) не отправляются: на сайте остаются выложенные ранее, обновляются отдельно по фидам.
rsync -a --delete --exclude .git --exclude .DS_Store \
  --exclude /modules/karta/feeds/ --exclude /modules/karta/gal/ --exclude /modules/karta/img/ --exclude /modules/karta/media/ \
  --exclude /data/ --exclude /404.html --exclude /.nojekyll app/ .pages/
# Рейтинг ЕРЗ: в демо нет сервера — снимок ответа /api/erz/<территория> из сохранённых срезов (данные ЕРЗ.РФ публичные)
if [ -f server/src/erz-sync.js ]; then mkdir -p .pages/data && node --input-type=module -e "
import { writeFileSync } from 'node:fs'; import { TERRITORIES } from './server/src/erz-sync.js'; import erz from './server/src/modules/erz.js';
const { api } = erz({ need() {} });
for (const t of Object.keys(TERRITORIES)) writeFileSync('.pages/data/erz-' + t + '.json', JSON.stringify(await api.erzRating(null, t)));"
fi
cp app/index.html .pages/404.html   # любой адрес раздела (/karta, /profile…) открывает тот же каркас
touch .pages/.nojekyll
cd .pages
git add -A
git commit -qm "Демо: $(git -C .. rev-parse --short HEAD)" || { echo 'Изменений нет'; exit 0; }
git push -q origin HEAD:main
echo 'Готово: https://nmsvglgf-hub.github.io (обновится через 1–2 минуты)'
