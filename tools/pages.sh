#!/bin/sh
# Демо на GitHub Pages: папка app/ целиком (с данными карты) → репозиторий nmsvglgf-hub.github.io.
# Сайт в корне адреса, потому что пути в приложении абсолютные. Без сервера ui.js сам входит в демо-режим.
# Данные карты берутся с диска — перед выкладкой обновите их: node server/src/karta-sync.js
set -e
cd "$(dirname "$0")/.."
[ -d .pages/.git ] || git clone https://github.com/nmsvglgf-hub/nmsvglgf-hub.github.io.git .pages
# Демо публично: без файлов данных сборки (сделки, рейтинг, КВ) и без комиссии и пометок для агентов в данных карты
rsync -a --delete --exclude .git --exclude .DS_Store \
  --exclude 'legacy/assets/deals-*' --exclude 'legacy/assets/erz-*' --exclude 'legacy/assets/rewards-*' app/ .pages/
node -e "
const f = '.pages/modules/karta/data/karta.json', fs = require('fs');
// fee — вознаграждение, kvNote — пометка о КВ, ссылки на агентский сайт trendagent
const k = JSON.parse(fs.readFileSync(f, 'utf8'), (key, v) => (key === 'fee' || key === 'kvNote' || /trendagent/.test(v) ? undefined : v));
fs.writeFileSync(f, JSON.stringify(k));"
cp app/index.html .pages/404.html   # любой адрес раздела (/karta, /profile…) открывает тот же каркас
touch .pages/.nojekyll
cd .pages
git add -A
git commit -qm "Демо: $(git -C .. rev-parse --short HEAD)" || { echo 'Изменений нет'; exit 0; }
git push -q origin HEAD:main
echo 'Готово: https://nmsvglgf-hub.github.io (обновится через 1–2 минуты)'
