#!/bin/sh
# Демо на GitHub Pages: папка app/ с данными всех разделов → репозиторий nmsvglgf-hub.github.io.
# Сайт в корне адреса, потому что пути в приложении абсолютные. Без сервера ui.js сам входит в демо-режим.
set -e
cd "$(dirname "$0")/.."
[ -d .pages/.git ] || git clone https://github.com/nmsvglgf-hub/nmsvglgf-hub.github.io.git .pages
# Публичное демо содержит данные всех разделов, включая карту, рейтинг, сделки и КВ.
rsync -a --delete --exclude .git --exclude .DS_Store app/ .pages/
cp app/index.html .pages/404.html   # любой адрес раздела (/karta, /profile…) открывает тот же каркас
touch .pages/.nojekyll
cd .pages
git add -A
git commit -qm "Демо: $(git -C .. rev-parse --short HEAD)" || { echo 'Изменений нет'; exit 0; }
git push -q origin HEAD:main
echo 'Готово: https://nmsvglgf-hub.github.io (обновится через 1–2 минуты)'
