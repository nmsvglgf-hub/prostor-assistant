# Карта новостроек

[Общая карта](../../../docs/MODULES.md#экраны) · [границы ядра](../../../docs/ARCHITECTURE.md#контракты-и-границы)

Вход: [index.js](index.js) → iframe [page.html](page.html). Допуск к данным — [http.js](../../../server/src/http.js).
Внутри страницы классические скрипты связаны общими переменными: порядок загрузки менять только после проверки потребителей.

| Блок | Следующая связь |
|---|---|
| [page.html](page.html) | Загрузка данных → `metro-new.js → basemap.js → filters.js → app.js → measure.js → tools.js → feeds.js → present.js → editor.js`. Ссылка со страницей ЖК (`#s=…"pg":true`) — класс `zk-only`: только страница, без карты; снимает feeds.js (`zkOnly`) при уходе на карту |
| [metro-new.js](metro-new.js) | `METRO_NEW`: новые станции, линии и МЦД со сроками (выгрузка molodostroy.ru) → слои `mnew-*` в basemap.js |
| [basemap.js](basemap.js) | MapLibre/OpenFreeMap → `kmap`, объект карты, слои и режим инструментов; палитра `PAL` по образцу Яндекс Карт (дороги по классам — `roadClass`, светлая и тёмная тема) |
| [maplibre-gl.js](maplibre-gl.js), [.css](maplibre-gl.css) | MapLibre GL 4.7.1 из npm (сверено по sha512 реестра), лицензия — [maplibre-gl.LICENSE.txt](maplibre-gl.LICENSE.txt). Свой файл, а не unpkg: чужой скрипт на странице с сессией мог бы действовать от имени сотрудника. Обновление — заменить три файла той же версии из пакета |
| [filters.js](filters.js) | `FACETS` и данные фильтров → [app.js](app.js): отбор и UI |
| [app.js](app.js) | Состояние `F`, выбор ЖК, карта/список/страница → [feeds.js](feeds.js). Чёлка над картой: `show` — переключатели маркеров «В продаже / Анонсы / Выгодно» (список не открывают); анонсы `ANN` — у очереди известного ЖК рядом с ним, иначе в середине района (примерно), клик — окно со ссылками. Показ вознаграждения агенту — галочкой в «Все фильтры» (кнопки «Выгода» на карте нет) |
| [tools.js](tools.js) | Кнопка «Метро» (`kartaMetro`), объект `map` → расчёты [measure.js](measure.js); пока инструмент активен, меняется обработка кликов |
| [feeds.js](feeds.js) | Фиды/фото/квартиры → карточка ЖК (`renderCard`, вид «Простор»: галерея, факты, квартиры, условия; при `window.kartaCard` app.js прежнюю карточку не рисует); страница застройщика `openDev`/`devShell` — меню его ЖК слева, страница ЖК (`openPage`) или обзор справа; использует состояние app.js, добавляет сохранение/восстановление вида |
| [present.js](present.js) | Подборка лотов для клиента (кнопки «В презентацию» ставит feeds.js: `lotOf`, `addBtn`) → ссылка через [presentations.js](../../../server/src/modules/presentations.js), открывается без входа в [share.html](share.html); PDF без библиотек (как калькулятор). Кнопка «Презентация» — в шапке карты, а на открытой странице ЖК — в шапке разделов `.zk-nav` из feeds.js |
| [editor.js](editor.js) | Правки поверх выгрузки из [karta-edits.js](../../../server/src/modules/karta-edits.js): `it.hot` («Выгодно»: ценник-градиент `zkb|g|…` и кнопка `modeHot` в app.js), `it.edit` → `shortDesc` (app.js) и `ourDesc` (feeds.js), `it.tag`/`it.fee`. «Разработчику» — кнопки в карточке, окно правки и список правок (кнопка под «Списком»). Грузится последним |
| Данные каталога/фидов | [karta-sync.js](../../../server/src/karta-sync.js) → feeds/gal/media; каталог ЖК проверять отдельно |
| Фиды от застройщиков | Центр управления → [dev-feeds.js](../../../server/src/dev-feeds.js): XML по ссылке → те же `feeds/<id>.json`; их ЖК — в `feeds/own.json`, karta-sync их не трогает |
| Фото с сайтов | [karta-photos.js](../../../server/src/karta-photos.js) → media и список фото → feeds.js |

Из оболочки: `kartaBack` / `kartaHome` (свайп, логотип; `shown` в index.js — возврат в раздел с посадочной карты, кроме перехода из поиска) и `kartaOpen(id)` — страница ЖК по номеру `it.i`; её зовёт [index.js](index.js) по `sessionStorage['pa.karta.open']` и сигналу `pa:karta-open` от поиска на [главной](../dashboard/index.js).

Обратные связи: изменение `F`, `selected`, `map`, `openPage/closePage` проверить в feeds.js и tools.js;
изменение полей фида — в синхронизации, фильтрах, карте и карточке ЖК. Это существующая связанность, не независимые ES-модули.
Большие `app.js`, `feeds.js` и page.html читать по найденным функциям, не целиком.
Данные `data/feeds/gal/media/img` и сторонние библиотеки не загружать в контекст ради навигации.

Проверка: [karta.test.js](../../../server/test/karta.test.js) — расчёты/синхронизация;
[core.test.js](../../../server/test/core.test.js) — доступ к данным.
UI: фильтр → выбор ЖК → квартиры → назад, восстановление вида, прокрутка, линейка/площадь и телефон.
