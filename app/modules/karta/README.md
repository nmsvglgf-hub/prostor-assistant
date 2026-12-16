# Карта новостроек

[Общая карта](../../../docs/MODULES.md#экраны) · [границы ядра](../../../docs/ARCHITECTURE.md#контракты-и-границы)

Вход: [index.js](index.js) → iframe [page.html](page.html). Допуск к данным — [http.js](../../../server/src/http.js).
Внутри страницы классические скрипты связаны общими переменными: порядок загрузки менять только после проверки потребителей.

| Блок | Следующая связь |
|---|---|
| [page.html](page.html) | Загрузка данных → `metro-new.js → basemap.js → filters.js → app.js → measure.js → tools.js → feeds.js → present.js`. Ссылка со страницей ЖК (`#s=…"pg":true`) — класс `zk-only`: только страница, без карты; снимает feeds.js (`zkOnly`) при уходе на карту |
| [metro-new.js](metro-new.js) | `METRO_NEW`: новые станции, линии и МЦД со сроками (выгрузка molodostroy.ru) → слои `mnew-*` в basemap.js |
| [basemap.js](basemap.js) | MapLibre/OpenFreeMap → `kmap`, объект карты, слои и режим инструментов |
| [maplibre-gl.js](maplibre-gl.js), [.css](maplibre-gl.css) | MapLibre GL 4.7.1 из npm (сверено по sha512 реестра), лицензия — [maplibre-gl.LICENSE.txt](maplibre-gl.LICENSE.txt). Свой файл, а не unpkg: чужой скрипт на странице с сессией мог бы действовать от имени сотрудника. Обновление — заменить три файла той же версии из пакета |
| [filters.js](filters.js) | `FACETS` и данные фильтров → [app.js](app.js): отбор и UI |
| [app.js](app.js) | Состояние `F`, выбор ЖК, карта/список/страница → [feeds.js](feeds.js) |
| [tools.js](tools.js) | Кнопка «Метро» (`kartaMetro`), объект `map` → расчёты [measure.js](measure.js); пока инструмент активен, меняется обработка кликов |
| [feeds.js](feeds.js) | Фиды/фото/квартиры → карточка ЖК (`renderCard`, вид «Простор»: галерея, факты, квартиры, условия; при `window.kartaCard` app.js прежнюю карточку не рисует); страница застройщика `openDev`/`devShell` — меню его ЖК слева, страница ЖК (`openPage`) или обзор справа; использует состояние app.js, добавляет сохранение/восстановление вида |
| [present.js](present.js) | Подборка лотов для клиента (кнопки «В презентацию» ставит feeds.js: `lotOf`, `addBtn`) → ссылка через [presentations.js](../../../server/src/modules/presentations.js), открывается без входа в [share.html](share.html); PDF без библиотек (как калькулятор). Кнопка «Презентация» — в шапке карты, а на открытой странице ЖК — в шапке разделов `.zk-nav` из feeds.js |
| Данные каталога/фидов | [karta-sync.js](../../../server/src/karta-sync.js) → feeds/gal/media; каталог ЖК проверять отдельно |
| Данные с сайтов застройщиков | Правила по сайтам — [karta-sites.js](../../../server/src/karta-sites.js), сборщик — [karta-photos.js](../../../server/src/karta-photos.js) → `media/`, `feeds/site-photos.json` (фото ЖК с фидом), `feeds/site-data.json` (ЖК без фида); квартиры ЖК без фида (`FLATS`) → `feeds/s<id>.json` и `feeds/media-s<id>.json` (вид фида, планировки — адреса на сайте застройщика), список — `feeds/site-flats.json`, в фильтры — через `writeFlatIndex` → feeds.js: `loadZkPhotos`, `siteOf` (карточка), `sitePage` и `section` (страница ЖК). Обновление — раз в час из server/src/main.js. Тесты — [karta-sites.test.js](../../../server/test/karta-sites.test.js) |

Из оболочки: `kartaBack` / `kartaHome` (свайп, логотип) и `kartaOpen(id)` — страница ЖК по номеру `it.i`; её зовёт [index.js](index.js) по `sessionStorage['pa.karta.open']` и сигналу `pa:karta-open` от поиска на [главной](../dashboard/index.js).

Обратные связи: изменение `F`, `selected`, `map`, `openPage/closePage` проверить в feeds.js и tools.js;
изменение полей фида — в синхронизации, фильтрах, карте и карточке ЖК. Это существующая связанность, не независимые ES-модули.
Большие `app.js`, `feeds.js` и page.html читать по найденным функциям, не целиком.
Данные `data/feeds/gal/media/img` и сторонние библиотеки не загружать в контекст ради навигации.

Проверка: [karta.test.js](../../../server/test/karta.test.js) — расчёты/синхронизация;
[core.test.js](../../../server/test/core.test.js) — доступ к данным.
UI: фильтр → выбор ЖК → квартиры → назад, восстановление вида, прокрутка, линейка/площадь и телефон.
