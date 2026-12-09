#!/bin/sh
# Демо на GitHub Pages: папка app/ без закрытых данных → репозиторий nmsvglgf-hub.github.io.
# Сайт в корне адреса, потому что пути в приложении абсолютные. Без сервера ui.js сам входит в демо-режим.
set -e
cd "$(dirname "$0")/.."
[ -d .pages/.git ] || git clone https://github.com/nmsvglgf-hub/nmsvglgf-hub.github.io.git .pages
# Демо публично: без данных карты (ЖК, фиды, фото — карта в демо пустая) и без файлов данных сборки (сделки, рейтинг, КВ)
PRIVATE='modules/karta/data modules/karta/feeds modules/karta/gal modules/karta/img modules/karta/media'
rsync -a --delete --exclude .git --exclude .DS_Store \
  --exclude 'modules/karta/data/' --exclude 'modules/karta/feeds/' --exclude 'modules/karta/gal/' \
  --exclude 'modules/karta/img/' --exclude 'modules/karta/media/' \
  --exclude 'legacy/assets/deals-*' --exclude 'legacy/assets/erz-*' --exclude 'legacy/assets/rewards-*' app/ .pages/
# rsync не удаляет исключённое, что уже лежит в .pages с прошлых выкладок, — убираем явно
(cd .pages && rm -rf $PRIVATE && rm -f legacy/assets/deals-* legacy/assets/erz-* legacy/assets/rewards-*)
cp app/index.html .pages/404.html   # любой адрес раздела (/karta, /profile…) открывает тот же каркас
touch .pages/.nojekyll
cd .pages
git add -A
git commit -qm "Демо: $(git -C .. rev-parse --short HEAD)" || { echo 'Изменений нет'; exit 0; }
git push -q origin HEAD:main
echo 'Готово: https://nmsvglgf-hub.github.io (обновится через 1–2 минуты)'
