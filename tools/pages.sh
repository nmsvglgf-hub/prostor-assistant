#!/bin/sh
# Демо на GitHub Pages: папка app/ без закрытых данных → репозиторий nmsvglgf-hub.github.io.
# Сайт в корне адреса, потому что пути в приложении абсолютные. Без сервера ui.js сам входит в демо-режим.
set -e
cd "$(dirname "$0")/.."
[ -d .pages/.git ] || git clone https://github.com/nmsvglgf-hub/nmsvglgf-hub.github.io.git .pages
# Демо публично: код, список ЖК карты и рейтинг — да; сделки из CRM, КВ застройщиков и консультации — нет, из карты вырезаются комиссия и пометки для агентов.
# Фиды, галереи и фото карты (сотни МБ) не отправляются: на сайте остаются выложенные ранее, обновляются отдельно по фидам.
rsync -a --delete --exclude .git --exclude .DS_Store \
  --exclude 'legacy/assets/deals-*' --exclude 'legacy/assets/rewards-*' --exclude /legacy/consult/ \
  --exclude /modules/karta/feeds/ --exclude /modules/karta/gal/ --exclude /modules/karta/img/ --exclude /modules/karta/media/ \
  --exclude /data/ --exclude /404.html --exclude /.nojekyll app/ .pages/
# rsync не удаляет исключённое, что уже лежит в .pages с прошлых выкладок, — убираем явно
rm -f .pages/legacy/assets/deals-* .pages/legacy/assets/rewards-*
rm -rf .pages/legacy/consult   # дашборд консультаций (под паролем) — только в рабочем ассистенте, расшифровывает сервер
node -e "
const f = '.pages/modules/karta/data/karta.json', fs = require('fs');
if (!fs.existsSync(f)) process.exit(0);
// fee — вознаграждение, kvNote — пометка о КВ, ссылки на агентский сайт trendagent
const k = JSON.parse(fs.readFileSync(f, 'utf8'), (key, v) => (key === 'fee' || key === 'kvNote' || /trendagent/.test(v) ? undefined : v));
fs.writeFileSync(f, JSON.stringify(k));"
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
