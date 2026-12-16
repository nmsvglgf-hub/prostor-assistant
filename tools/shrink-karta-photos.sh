#!/bin/sh
# Сжать фото карты для выкладки: JPEG и PNG больше 500 КБ — до 1600 px по большей стороне, JPEG с качеством 80.
# Оригиналы — в ~/prostor-media-backup (вернуть: rsync -a ~/prostor-media-backup/ ./). WebP не трогаем: sips их не пишет.
# Запуск из любой папки: sh tools/shrink-karta-photos.sh [--publish]  (--publish — затем выложить GitHub Pages заново)
set -e
cd "$(dirname "$0")/.."
M=app/modules/karta/media
B="$HOME/prostor-media-backup"
[ -d "$M" ] || { echo "Нет папки $M"; exit 1; }
before=$(du -sk "$M" | cut -f1)
n=0
find "$M" -type f \( -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' \) -size +500k > /tmp/shrink-list.$$
total=$(wc -l < /tmp/shrink-list.$$ | tr -d ' ')
while IFS= read -r f; do
  n=$((n + 1))
  [ -e "$B/$f" ] || rsync -aR "$f" "$B/"
  sips -Z 1600 -s formatOptions 80 "$f" >/dev/null 2>&1 || echo "Пропущено: $f"
  [ $((n % 50)) -eq 0 ] && echo "Сжато $n из $total"
done < /tmp/shrink-list.$$
rm -f /tmp/shrink-list.$$
after=$(du -sk "$M" | cut -f1)
echo "Фото карты: было $((before / 1024)) МБ, стало $((after / 1024)) МБ (сжато файлов: $total). Оригиналы: $B"
if [ "$1" = "--publish" ]; then
  # Прерванная выкладка оставила неотправленный коммит с полноразмерными фото — убираем его и собираем заново
  [ -d .pages/.git ] && git -C .pages reset -q --hard origin/main
  sh tools/pages.sh
fi
