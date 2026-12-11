# Архитектура

Отдельный продукт ПРОСТОРа, не cube CRM, но модули устроены как в cube CRM, чтобы их можно было перенести.
Стек: Node ≥ 22 без зависимостей (`node:http`, `node:sqlite`, `node:crypto`, `node:tls`), фронт — ES-модули без сборщика.

## Слои

```
браузер ── app/index.html → app/core/main.js (оболочка, роутинг /<раздел>)
             ├─ app/core/catalog.js   разделы и стартовые роли — общий файл для фронта и сервера
             ├─ app/core/ui.js        api(), notice/say, busy, mskTime/when — общие помощники
             ├─ app/core/legacy.js    встраивание готовой сборки ПРОСТОРа (app/legacy) окном на роль
             └─ app/modules/<id>/     свои экраны: { id, title, render(), mount(root,{me}), full?, focus?, shown? }
                                      karta и studio — свои страницы в iframe (page.html), отдельные стили
сервер ── server/src/main.js → env.js (база, ключ, почта) → http.js → core.js
             ├─ http.js       адреса из модулей, cookie-сессия, лимиты, статика с gzip/ETag, допуск к данным
             ├─ core.js       собирает ctx и подключает server/src/modules/*
             ├─ modules/*.js  export default (ctx) => ({ api, routes }); друг друга не вызывают
             ├─ schema.sql + migrations.js   база SQLite (server/.data/assistant.db)
             └─ backup.js     копия базы раз в день (14 шт.)
```

## Поток запроса

`http.js` находит маршрут из `core.routes` → лимит попыток → `r.user()` по cookie → метод модуля →
`ctx.need(user, '<раздел>')` проверяет допуск → JSON. Ошибки — `CoreError(code, status)` из `kit.js`.

## Права

- Роли — в базе (таблица `roles`), владельцы правят их в центре управления. `ROLES` в `catalog.js` — стартовый набор
  для новой базы; роль «Разработчик» (`seesAll`) только в коде, в базу не попадает.
- Кто какой раздел видит — галочки `role_modules`. Владелец (`users.is_owner`) видит всё и центр управления.
- Разделы сборки открываются в виде не выше роли сотрудника (`legacyRole` в `catalog.js`).
- Данные сборки (`LEGACY_DATA`) и данные карты отдаются только тем, у кого открыт соответствующий раздел (`http.js`).

## База

Таблицы: `users` (почта и телефон зашифрованы AES-256-GCM, слепой индекс почты), `login_locks` (блокировка за перебор по паре «сотрудник + адрес»), `sessions`, `codes`, `roles`,
`role_modules`, `tours`, `tour_signups`, `tour_people` (архив участников с листов туров), `presentations` (подборки карты для клиента, ссылка без входа), `fixations` (заявки на фиксацию клиентов), `events` (сырые клики, 90 дней), `events_daily` (сводка без срока), `audit`.
Новая база — `schema.sql`; существующие доводятся шагами `MIGRATIONS` (номер = `user_version`).

## Внешнее

- Карта: MapLibre + OpenFreeMap (без ключа); данные карты тянут `karta-sync.js` и `karta-photos.js`.
- Почта: свой SMTP-клиент `mail.js`; без `PA_SMTP_HOST` письма печатаются в консоль.
- Демо без сервера: `tools/pages.sh` → GitHub Pages; `ui.js` сам входит в демо-режим. Демо публично: в него не попадают файлы сделок (`deals-*`) и КВ (`rewards-*`) сборки, из данных карты вырезаются комиссия, пометки о КВ и ссылки TrendAgent. Фиды, галереи и фото карты (`karta/feeds|gal|img|media`) скрипт не отправляет — на сайте остаются выложенные ранее. Рейтинг ЕРЗ (публичные данные) кладётся снимком в `data/erz-<территория>.json`; сами срезы лежат вне `app/` (`server/.data/erz/`).

## Связи блоков

Это путь запроса и данных; карта импортов каждого модуля находится в [MODULES.md](MODULES.md).

```mermaid
flowchart LR
  Screen[Экран] --> Client[core/ui.js: api]
  Client --> HTTP[HTTP: cookie и маршрут]
  HTTP --> Feature[api/routing функционального модуля]
  Feature --> Context[ctx: права, данные, аудит]
  Context --> DB[(SQLite)]
  Context --> Mail[Почтовый адаптер]
  Catalog[core/catalog.js] --> Shell[Оболочка и меню]
  Catalog --> Context
  Core[core.js: сборка] -. подключает .-> Feature
  Core -. создаёт .-> Context
```

[Экран](MODULES.md#экраны) → [HTTP](../server/src/http.js) → [серверный модуль](MODULES.md#сервер) →
[ctx](#ядро-ctx) → [схема](../server/src/schema.sql) / [почта](../server/src/mail.js) → тесты в строке модуля.
Карта и студия вместо бизнес-API идут в собственные страницы: [карта](../app/modules/karta/README.md),
[студия](../app/modules/studio/README.md). Их данные и экспорт не следует искать в серверных CRUD-модулях.

## Ядро ctx

Контракт задан объектом `ctx` в [core.js](../server/src/core.js); не создавать вторую реализацию или отдельный реестр.
- Данные: `one/all/run/tx`, `cipher`, `byId/byEmail/emailOf/publicUser`.
- Доступ: `roles/role/modulesOf/need/owner/corporate`.
- Инфраструктура: `send/audit/cleanup/now/log/appUrl/emailCodes`; `db` передаётся существующим контрактом.
- Возвращаемое модулем `api` собирается в ядро; `routes` содержит HTTP-обработчики модуля.
  Дубли имён методов и адресов уже проверяются ядром и structure.test.js.

Изменение контракта: найти всех потребителей изменённого поля → проверить сигнатуры и права →
изменить ядро и потребителей одной правкой → выполнить общие тесты. Обратные связи — [общие блоки](MODULES.md#если-меняется-общий-блок).

## Контракты и границы

1. Каталог разделов — `app/core/catalog.js`, сборка серверных модулей — `server/src/core.js`.
   Документы описывают эти источники; не вводить параллельный список для запуска приложения.
2. Серверный модуль использует ctx и общие библиотеки (`kit.js`, `crypto.js`, каталог).
   Не импортирует соседний функциональный модуль, HTTP, env или сборщик core/main обратно.
   Новый общий код размещается в существующем ядре/общей библиотеке, без зависимости общего слоя от функции.
3. Экран использует своё поддерево и `app/core/`; не импортирует реализацию другого экрана или серверный код.
   Связь между функциями — через имеющийся API и общие контракты, без прямого вызова чужих внутренностей.
4. Пользователь и доступ проверяются на сервере: `r.user()` → `ctx.need` / `ctx.owner` и предметные ограничения.
   Видимость меню и роль внутри legacy не заменяют эту проверку.
5. Схема новой базы и миграции существующей меняются вместе. `users` и роли — общие данные;
   модули не создают собственные копии аккаунтов и не обходят шифрование/аудит ядра.

[module-boundaries.test.js](../server/test/module-boundaries.test.js) проверяет границы литеральных ES-импортов.
Он не анализирует вычисляемые импорты, глобальные переменные классических скриптов или содержимое бандлов;
такие связи проверять по локальной карте и в браузере. Известные локальные связи не разрывать ради схемы:
например, движок студии и аудит импортируют друг друга внутри одного модуля.

## Навигация по общему ядру

| Блок | Потребители и следующая связь |
|---|---|
| [catalog.js](../app/core/catalog.js) | [main.js](../app/core/main.js) и серверный [core.js](../server/src/core.js) → [права](#права) |
| [ui.js](../app/core/ui.js) | Экраны → API/ошибки/форматирование; обратных потребителей найти по имени изменяемого экспорта |
| [legacy.js](../app/core/legacy.js) | Оболочка → окна сборки → каталог/роль и [track.js](../app/core/track.js) |
| [drops.js](../app/core/drops.js), [icons.js](../app/core/icons.js), [app.css](../app/core/app.css), [cube-theme.css](../app/core/cube-theme.css) | Оболочка/экраны/iframe → оформление, события и анимации |
| [mortgage.js](../app/core/mortgage.js) | Экран калькулятора → чистый ипотечный расчёт; формулы закреплены [mortgage.test.js](../server/test/mortgage.test.js) |
| [main.js сервера](../server/src/main.js), [env.js](../server/src/env.js) | Конфигурация → core + HTTP + [backup.js](../server/src/backup.js); секретные файлы не читать |
| [crypto.js](../server/src/crypto.js), [kit.js](../server/src/kit.js), [mail.js](../server/src/mail.js) | Ядро/серверные модули → шифрование, ошибки/время, отправка писем |
| [admin.js](../server/src/admin.js), [seed.js](../server/src/seed.js), [pages.sh](../tools/pages.sh) | Служебные команды → та же конфигурация/ядро или отдельное демо; запускать только в рамках соответствующей задачи |
