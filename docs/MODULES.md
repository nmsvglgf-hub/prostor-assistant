# Карта модулей

Начать со строки своей задачи. Ссылки ведут к коду, следующему слою и проверкам.
Общий контракт — [архитектура](ARCHITECTURE.md#контракты-и-границы); порядок правок — [соглашения](CONVENTIONS.md).
Код остаётся источником истины для сигнатур и адресов; перед правкой сверить нужный обработчик.

## Экраны

Все экраны подключает [оболочка](../app/core/main.js) по [каталогу](../app/core/catalog.js).
Общий клиент API и сообщения — [ui.js](../app/core/ui.js), анимации — [drops.js](../app/core/drops.js).

| Блок → точка входа | Следующий блок | Данные и права | Проверка |
|---|---|---|---|
| [Вход](../app/modules/login/index.js) | [auth](#auth) — пароль/код; [users](#users) — заявка на доступ | Неавторизованный пользователь; почта через ядро | [core.test.js](../server/test/core.test.js), [mail.test.js](../server/test/mail.test.js) |
| [Главная](../app/modules/dashboard/index.js) | [tours](#tours) — `/api/tours` (ближайшие, запись/отмена, явка у организаторов); [duty](#duty) — `/api/duty`; [deals](#deals) — `/api/deals/recent`; поиск ЖК — `karta/data/karta.json` → `pa.karta.open` / `pa:karta-open` → [карта](../app/modules/karta/README.md) (`kartaOpen`); разделы — [каталог](../app/core/catalog.js) | Блоки и поиск — только по `me.modules`; статистика сборки — ссылкой, без цифр | [structure.test.js](../server/test/structure.test.js), [duty.test.js](../server/test/duty.test.js), [deals.test.js](../server/test/deals.test.js); UI под ролями, телефон, тёмная тема |
| [Профиль](../app/modules/profile/index.js) | [auth](#auth) — пароль/телефон | Только свой профиль | [core.test.js](../server/test/core.test.js) |
| [Личный кабинет](../app/modules/cabinet/index.js) — ссылка с имени в шапке | [cabinet](#cabinet) — свои цифры, сроки, воронка, туры; [notifications](#notifications) — лента и настройки | Любой вошедший, только своё; блоки фиксации и туров — по разделам роли | [notifications.test.js](../server/test/notifications.test.js); UI — телефон, тёмная тема |
| [Колокольчик](../app/core/bell.js) — в шапке [main.js](../app/core/main.js) | [notifications](#notifications) — `/unread` раз в минуту, пока вкладка видна | Свои уведомления | [notifications.test.js](../server/test/notifications.test.js) |
| [Центр управления](../app/modules/control/index.js) | [access](#access); вкладка источников — [сборка](#legacy) | Владелец; роли, сотрудники, галочки | [core.test.js](../server/test/core.test.js) |
| [Фиды от застройщиков](../app/modules/dev-feeds/index.js) — вкладка центра управления | [dev-feeds](#dev-feeds) | Владелец; застройщики и ЖК — из `karta/data/karta.json` | [dev-feeds.test.js](../server/test/dev-feeds.test.js); UI — подключить/ошибка/отключить |
| [Консоль](../app/modules/dev-console/index.js) | [users](#users) — сотрудники; [activity](#activity) — статистика | Доступ к dev-console; ограничения выдачи ролей | [core.test.js](../server/test/core.test.js) |
| [Фиксация клиентов](../app/modules/fixation/index.js) | [fixations](#fixations) — карточки клиентов (по телефону), новый клиент или фиксация в карточку, несколько ЖК за раз; «Продлить», «Оспорить», этап сделки | Раздел `fixation`; застройщики и ЖК — из `karta/data/karta.json` | [fixations.test.js](../server/test/fixations.test.js); UI — окно заявки, плашка «Уникален до» |
| [Заявки на фиксацию](../app/modules/fixation-desk/index.js) | [fixations](#fixations) — карточки клиентов из заявок всех агентов, ответ по каждой фиксации; «Ждут ответа» = новые + продления + споры | Раздел `fixation-desk` (роль «Фиксатор») | [fixations.test.js](../server/test/fixations.test.js); UI — ответ, файл |
| [Настройка фиксации](../app/modules/fixation-control/index.js) — вкладка центра управления | [access](#access) — те же галочки `fixation` / `fixation-desk` | Владелец | [core.test.js](../server/test/core.test.js) |
| [КВ застройщиков](../app/modules/commission/index.js) | [commission](#commission) — `/api/commission`; «Зафиксировать» → [фиксация](../app/modules/fixation/index.js) (`sessionStorage` `pa.fix`); карточка ЖК на карте → сюда (`pa.kv`, `window.paGo`) | Раздел `commission`; фото ЖК — `karta/img` и с этим разделом | [commission.test.js](../server/test/commission.test.js) |
| [Брокер-туры](../app/modules/tours/index.js) | [Цепочка тура](../app/modules/tours/README.md) → [tours](#tours) | Организаторы создают; сотрудники записываются | [tours.test.js](../server/test/tours.test.js) |
| [Ипотечный калькулятор](../app/modules/calculator/index.js) | [Формулы и связи](../app/modules/calculator/README.md) → расчёт [mortgage.js](../app/core/mortgage.js) в ядре | Без сервера; условия в localStorage браузера | [mortgage.test.js](../server/test/mortgage.test.js) — сверка с calcus.ru, правила семейной |
| [Студия 3.0](../app/modules/studio/index.js) | [Карта студии](../app/modules/studio/README.md) → анкета/модель/движок | Проект в IndexedDB браузера, серверного сохранения нет | UI: сохранение, PNG, ZIP; [structure.test.js](../server/test/structure.test.js) проверяет подключение |
| [Карта новостроек](../app/modules/karta/index.js) | [Карта зависимостей](../app/modules/karta/README.md) → скрипты/фиды | Допуск к статическим данным через [http.js](../server/src/http.js) | [karta.test.js](../server/test/karta.test.js), UI карты |
| [Аналитика консультаций](../app/modules/consult-dash/index.js) | [consult](#consult) — `/api/consult/dashboard` | Раздел `consult-dash`; пароль дашборда — только на сервере | [consult.test.js](../server/test/consult.test.js); UI — дашборд без формы пароля; строка «Встречи» открывает окно с полным ревью ([review.js](../app/modules/consult-dash/review.js)) |
| [Рейтинг застройщиков](../app/modules/erz/index.js) | [Сбор и данные](../app/modules/erz/README.md) → [erz](#erz) → [erz-sync.js](../server/src/erz-sync.js) | Допуск erz; срезы в `PA_ERZ_DIR` (вне статики); статус и запуск — владелец | [erz.test.js](../server/test/erz.test.js) |

## Сервер

Каждый модуль получает [ctx](ARCHITECTURE.md#ядро-ctx), возвращает `{ api, routes }` и подключается в [core.js](../server/src/core.js).
[http.js](../server/src/http.js) обслуживает `routes`. Таблицы ниже используются модулем, но не являются его приватной базой.
Схема и миграции: [schema.sql](../server/src/schema.sql) ↔ [migrations.js](../server/src/migrations.js) (SQLite) и
[deploy/mssql/schema.sql](../deploy/mssql/schema.sql) (MS SQL). Запросы идут через слой [db/](../server/src/db/) — `ctx.one/all/run/tx`, всё асинхронное;
тесты ядра — на SQLite в памяти, с `PA_TEST_MSSQL` — на тестовой базе MS SQL ([for-tests.js](../server/src/db/for-tests.js), [db.test.js](../server/test/db.test.js)).

### auth

[auth.js](../server/src/modules/auth.js) ← вход, профиль и оболочка (`/api/me`).
- API: `/api/auth/login`, `/code`, `/logout`, `/password`; `/api/me`, `/api/me/phone[/confirm]`; `/api/me/view-as` — разработчик смотрит глазами роли (поле `sessions.view_as`, переключатель в шапке — `core/main.js`).
- Следом: ctx для пользователей/шифрования/почты/допусков → `users`, `login_locks`, `sessions`, `codes`; аудит через ctx. Адрес запроса (`r.ip`, за прокси — `PA_TRUST_PROXY`) приходит из [http.js](../server/src/http.js).
- Связанные изменения: [клиент API](../app/core/ui.js), [почта](../server/src/mail.js), [crypto.js](../server/src/crypto.js).
- Проверка: [core.test.js](../server/test/core.test.js), [mail.test.js](../server/test/mail.test.js).

### erz

[erz.js](../server/src/modules/erz.js) ← экран рейтинга. Данные — файлы срезов, не база: их пишет только [erz-sync.js](../server/src/erz-sync.js) (расписание в [main.js](../server/src/main.js) или команда).
- API: `/api/erz/:territory` (msk, mo, rf; допуск erz); `/api/control/erz` — статус, `POST /api/control/erz/sync` — запуск (владелец).
- Следом: `snapshots`/`readStatus` из erz-sync.js; ЕРЗ (`erzrf.ru/erz-rest-oa/top-developers`) — только из сборщика, не из запросов сотрудников.
- Проверка: [erz.test.js](../server/test/erz.test.js) — подставной ЕРЗ, сравнение срезов, права.

### users

[users.js](../server/src/modules/users.js) ← заявка на доступ и консоль.
- API: `/api/auth/access`, `/api/dev/users[/bulk|/:id/reset]`, `/api/dev/bulk/:id`.
- Следом: ctx для домена почты/ролей/отправки писем → `users`, `sessions`; аудит через ctx.
- Связанные изменения: [auth](#auth) использует те же аккаунты и сессии, но прямого импорта между модулями нет.
- Проверка: [core.test.js](../server/test/core.test.js), при изменении отправки писем — [mail.test.js](../server/test/mail.test.js).

### access

[access.js](../server/src/modules/access.js) ← центр управления.
- API: `/api/control`, `/api/control/users[/:id]`, `/api/control/access`, `/api/control/roles[/:id]`.
- Следом: ctx.owner/roles/role/tx → `users`, `sessions`, `roles`, `role_modules`, чтение `audit`.
- Обратная связь: смена роли/галочек влияет на [оболочку](../app/core/main.js), [auth](#auth), [все допуски ядра](ARCHITECTURE.md#ядро-ctx).
- Проверка: [core.test.js](../server/test/core.test.js), [structure.test.js](../server/test/structure.test.js).

### activity

[activity.js](../server/src/modules/activity.js) ← [track.js](../app/core/track.js) во всех окнах; статистику читает консоль.
- API: `POST /api/track` (не больше 60 пачек в минуту от сотрудника), `GET /api/dev/stats`, `GET /api/dev/users/:id`.
- Следом: ctx.modulesOf/need/cleanup/tx → `events`, `events_daily`, `users`.
- Связанные изменения: [маскирование подписей](../app/core/ui.js); не отправлять личные данные в кликах.
- Проверка: [core.test.js](../server/test/core.test.js), [structure.test.js](../server/test/structure.test.js).

### tours

[tours.js](../server/src/modules/tours.js) ← [экран и цепочка тура](../app/modules/tours/README.md).
- API: `GET/POST /api/tours`, `PATCH /api/tours/:id`, `POST/DELETE /api/tours/:id/signup`, `PUT /api/tours/:id/attendance/:user`.
- Следом: ctx.need/tx/audit/cipher/now → `tours`, `tour_signups`, чтение `users`. ЖК тура — `tours.zks` (номера ЖК карты через запятую, до 5 за поездку; у туров из плана — по названию каждой части «А + Б»), список ЖК читается из `karta/data/karta.json` (общий слой [developers.js](../server/src/developers.js)); ответственный — `responsible_id`: консультант или имя из `TOUR_RESPONSIBLE`, его телефон видят все. Фото ЖК карты (`karta/img|gal|media/`) [http.js](../server/src/http.js) отдаёт и с доступом к турам. Google-план и листы туров (участники → `tour_people`) подтягивает [main.js](../server/src/main.js) → `syncTours`, `syncTourLists` при запуске и раз в час; там же `syncManagers` (метод ядра [core.js](../server/src/core.js), не модуля туров) — лист «Контакты менеджеров застройщиков» (его читает раздел сборки «Контакты застройщиков»), в памяти процесса (`ctx.managers`, разбор и подбор — developers.js, их же читает [commission](#commission)): к каждому ЖК тура в ответе `managers` — лучший менеджер по звёздам в графе «Оценка» (пока там слова), затем по оценке, телефону и свежести.
- Связанные изменения: телефон из [профиля](../app/modules/profile/index.js); роль и галочки из [access](#access).
- Обратная связь: ответ `/api/tours` читает и [главная](../app/modules/dashboard/index.js) (`going`, `sheet`, `mine`, `free`, `canManage`) — при смене полей проверить её.
- Проверка: [tours.test.js](../server/test/tours.test.js); схема/миграции — также [structure.test.js](../server/test/structure.test.js).

### duty

[duty.js](../server/src/modules/duty.js) ← [главная](../app/modules/dashboard/index.js).
- API: `GET /api/duty` — дежурный сейчас и следующая смена (по Москве), с доступом к разделу `duty`. Ночная смена («20:00–08:00») — «сейчас» до утра следующего дня.
- Следом: Google-таблица «График дежурств» → [main.js](../server/src/main.js) `syncDuty` при запуске и раз в 15 минут → память процесса (в базу не пишется); разбор CSV — `csv` в [kit.js](../server/src/kit.js).
- Связанные изменения: раздел «График дежурств» остаётся в сборке и читает ту же таблицу сам.
- Проверка: [duty.test.js](../server/test/duty.test.js).

### deals

[deals.js](../server/src/modules/deals.js) ← [главная](../app/modules/dashboard/index.js).
- API: `GET /api/deals/recent` — последние сделки и число за 30 дней, с доступом к разделу `deals`. Наружу только `zk`, `square`, `price`: агенты, консультант, комиссия и клиент не отдаются (решение владельца 2026-12-09).
- Следом: файл данных сборки `app/legacy/assets/deals-*.js` (тот же, что у раздела «Подтверждённые сделки»); читается при первом запросе и заново — только после обновления сборки. Срывы и закрепления не входят (по `alias` статуса).
- Проверка: [deals.test.js](../server/test/deals.test.js) — в том числе, что лишние поля не уходят.

### presentations

[presentations.js](../server/src/modules/presentations.js) ← [present.js и share.html карты](../app/modules/karta/README.md).
- API: `POST /api/karta/presentations` (вход + раздел карты; предел тела 4 МБ — планировки; не больше 200 подборок в сутки от сотрудника), `GET /api/karta/p/:id` — **без входа**, по ключу ссылки.
- Следом: ctx.need/run/one/cipher/now → `presentations` (снимок лотов по белому списку полей, срок 90 дней).
- Проверка: [presentations.test.js](../server/test/presentations.test.js); UI — подборка в карте, ссылка, PDF.

### karta-edits

[karta-edits.js](../server/src/modules/karta-edits.js) ← [editor.js карты](../app/modules/karta/README.md).
- API: `GET /api/karta/edits` (раздел карты; `canEdit` — роль с seesAll, ей же `meta`: кто и когда правил — для списка правок), `PUT /api/karta/edits/:zk` (только «Разработчик»; пустая правка удаляется).
- Следом: ctx.need/role/run/all/audit → `karta_edits` (пометка «Выгодно» и наши тексты поверх выгрузки; фиды не правятся).
- Проверка: [karta-edits.test.js](../server/test/karta-edits.test.js); UI — ценник «Выгодно», кнопка режима, окно правки в карточке.

### dev-feeds

[dev-feeds.js](../server/src/modules/dev-feeds.js) ← [вкладка «Фиды от застройщиков»](../app/modules/dev-feeds/index.js).
- Ссылка фида — только внешний http(s)-адрес (не localhost и не внутренняя сеть, проверка и после переадресаций); тело читается потоком до 60 МБ. Ссылки лотов (`url`, `plan`) из фида — только http(s).
- API (владелец): `GET /api/control/feeds` — застройщики карты со статусом фида; `PUT /api/control/feeds` `{ developer, url }` — сохранить и сразу загрузить (пустая ссылка — отключить); `POST /api/control/feeds/sync` `{ developer }`.
- Следом: ссылки и итог загрузки → `developer_feeds`; разбор XML (формат Яндекс Недвижимости) и запись — [server/src/dev-feeds.js](../server/src/dev-feeds.js) → `karta/feeds/<id>.json`, `index.json`, `flats.json`, `media-<id>.json` (планировки), `own.json` (чьи ЖК). Расписание — [main.js](../server/src/main.js) `syncDevFeeds` раз в 6 часов.
- Обратная связь: карта читает те же файлы ([feeds.js](../app/modules/karta/feeds.js), [app.js](../app/modules/karta/app.js)); [karta-sync.js](../server/src/karta-sync.js) пропускает ЖК из `own.json`. Сбой загрузки квартиры на карте не стирает.
- Проверка: [dev-feeds.test.js](../server/test/dev-feeds.test.js).

### fixations

[fixations.js](../server/src/modules/fixations.js) ← [экран агента](../app/modules/fixation/index.js) и [экран фиксатора](../app/modules/fixation-desk/index.js).
- Карточка клиента — заявки с одним телефоном (`phone_idx`, слепой индекс; старые строки заполняются при запуске): агенту — из своих заявок, фиксатору — из всех.
- API: `GET/POST /api/fixations` (свои карточки `[{ phone, client, updatedAt, fixations }]` / новые заявки: клиент, телефон, примечание и `objects` — до 10 ЖК; ответ — карточка клиента; раздел `fixation`), `GET /api/fixations/options` (застройщики и ЖК карты),
  `GET /api/fixations/desk` (карточки из всех заявок; `fixation-desk`), `PATCH /api/fixations/:id` (ответ: `work` | `unique` + `until` | `not_unique`, комментарий, файл до 3 МБ), `GET /api/fixations/:id/file` (своя заявка или фиксатор). Не больше 30 новых заявок в час от сотрудника (`too_many_fixations`).
- Имя файла ответа хранится отдельно (`file_name_enc`, миграция 15; старые строки дописываются при первом чтении) — список не расшифровывает файлы. Окончательный ответ можно поправить, прежний пишется в аудит («было: …»).
- Следом: ctx.need/modulesOf/cipher/audit → `fixations` (клиент, телефон, примечание, ответ и файл зашифрованы; заявки не удаляются), чтение `users`; список застройщиков — `kartaDevelopers` из [dev-feeds.js](../server/src/dev-feeds.js).
- Ответ пишет одна функция `settle` (`source`: `manual` | `api`) — точка подключения ответов застройщиков по API; она же уведомляет агента.
- Повтор: тот же агент, телефон и ЖК (без «ЖК», ё=е) при открытой заявке или действующей уникальности — `fixation_duplicate`.
- `POST /api/fixations/:id/request` `{action: extend|dispute, comment}` — своя заявка: продление из `unique`, спор из `not_unique` (комментарий обязателен), иначе `fixation_state`; статусы `extend`/`dispute` снова ждут фиксатора.
- `PUT /api/fixations/:id/stage` `{stage}` — этап сделки своей заявки (`DEAL_STAGES` в [catalog.js](../app/core/catalog.js)).
- `fixationReminders()` — раз в час из [main.js](../server/src/main.js): за 7 и 1 день до конца уникальности и после конца, каждое один раз (`reminded`).
- Проверка: [fixations.test.js](../server/test/fixations.test.js).

### notifications

[notifications.js](../server/src/modules/notifications.js) ← [колокольчик](../app/core/bell.js) и [кабинет](../app/modules/cabinet/index.js).
- Пишут модули через `ctx.notify(userId, {kind, title, body, link})` (заголовок и текст зашифрованы; заблокированным и отключившим этот вид — не пишется) и `ctx.usersWith(module)`. Виды — `NOTIFY_KINDS` в [catalog.js](../app/core/catalog.js); `account` (роль, пароль) отключить нельзя.
- Кто пишет: fixations (ответ, сроки, новые заявки/продления/споры фиксаторам), tours (новый тур, отмена, перенос, место из листа ожидания), access (открыт раздел, смена роли), users (приветствие), auth (пароль изменён).
- API: `GET /api/notifications` (последние 50, `unread`, `off`), `GET /api/notifications/unread`, `POST /api/notifications/read` `{ids?}`, `PUT /api/notifications/settings` `{off}` (`users.notify_off`). Старше 90 дней удаляются при уборке.
- Проверка: [notifications.test.js](../server/test/notifications.test.js).

### cabinet

[cabinet.js](../server/src/modules/cabinet.js) ← [кабинет](../app/modules/cabinet/index.js). `GET /api/cabinet` — имя, роль, дата начала; `fixation` (клиенты, уникальны, ждут, кончаются за 7 дней, воронка по этапам) — если открыт раздел `fixation`; `tours` (свои будущие записи) — если `tours`. Только чтение.

### commission

[commission.js](../server/src/modules/commission.js) ← [экран КВ](../app/modules/commission/index.js) и карточка ЖК карты ([feeds.js](../app/modules/karta/feeds.js) → `/api/commission/zk`).
- API: `GET /api/commission` (застройщики → ЖК: КВ одной цифрой, условия, ЖК карты, до 3 менеджеров), `GET /api/commission/zk` ({ номер ЖК: КВ }); оба — раздел `commission`.
- Следом: ctx.need, `ctx.managers` (лист менеджеров, обновляется раз в час — новые контакты появляются сами), ЖК карты — [developers.js](../server/src/developers.js). Цифры — [server/kv.csv](../server/kv.csv) (выгрузка таблицы ТрендАгента из сборки на 2026-12-01); появится Google-таблица — ссылку в `KV_SHEET_CSV`, [main.js](../server/src/main.js) заберёт её раз в час (`syncCommission`).
- ЖК карты ищется по названию сначала у того же застройщика, у чужого — только точное совпадение.
- Логотипы застройщиков на экране КВ не показываются (были сломаны); статика осталась в `app/modules/commission/logos/` (`index.json`: застройщик → сайт, файл, `dark`, `rejected`); собирает [tools/kv-logos.mjs](../tools/kv-logos.mjs) с официальных сайтов, вручную не правятся, кроме флагов после просмотра.
- Проверка: [commission.test.js](../server/test/commission.test.js), [kv-logos.test.mjs](../tools/kv-logos.test.mjs).
- `ctx.kvByZk()` — { номер ЖК карты: КВ } для других разделов (топ КВ в [dev-contacts](#dev-contacts)).

### dev-contacts

[dev-contacts.js](../server/src/modules/dev-contacts.js) — верхние блоки раздела «Контакты застройщиков» (сам раздел из [сборки](#legacy)). Экран — [legacy-dev-contacts.js](../app/core/legacy-dev-contacts.js): [legacy.js](../app/core/legacy.js) ставит его в окно сборки, он в разделе `#dev-contacts` (класс `.dc-groups` у сборки есть и в «Сделках», «Аренде», «Дежурствах» — опора только на адрес) ставит свои блоки перед карточкой списка `.dc-groups` и прячет плитки сборки `section.ig`, если они есть (у агента их нет) (без доступа или при ошибке остаются плитки сборки); топ КВ — карусель с фото ЖК карты (`karta/img`); поиск сборки по названию застройщика оставляет только его группы (`devQuery`, иначе комментарии вида «работал у Самолёта» тянут чужих); ЖК → карта (`pa.karta.open`, `paGo`), «Зафиксировать» → `paGo('fixation')`.
- API: `GET /api/dev-contacts` — `hot` (ЖК «Выгодно» из `karta_edits` с КВ и менеджерами), `fixations` (свои открытые заявки: new, work, unique до неистёкшей даты — с менеджером ЖК), `top` (топ КВ: свой список из `kv_top`, пустой — 5 ЖК с самой высокой КВ по верху диапазона, `topAuto`), `canEditTop`, редактору ещё `kvOptions`; `PUT /api/dev-contacts/top` `{ zks: [номера ЖК] }` — до 10, только владелец и роль с seesAll. Оба — раздел `dev-contacts`.
- Следом: ctx.need/role/all/tx/audit, `ctx.managers`, `ctx.kvByZk` ([commission](#commission)), ЖК карты — [developers.js](../server/src/developers.js); пишет только `kv_top`, читает `karta_edits`, `fixations`.
- Проверка: [dev-contacts.test.js](../server/test/dev-contacts.test.js).

### consult

[consult.js](../server/src/modules/consult.js) ← [экран «Аналитика консультаций»](../app/modules/consult-dash/index.js).
- Дашборд консультаций — одна HTML-страница на GitHub Pages (`CONSULT_URL`), зашифрована паролем. [main.js](../server/src/main.js) `syncConsult` скачивает её при запуске и раз в час, сервер расшифровывает паролем `PA_CONSULT_PASS` (`server/.env`) и держит в памяти; пока свежей нет — копия из сборки (`app/legacy/consult/index.html`). Пароль в браузер не уходит.
- API: `GET /api/consult/dashboard` → `{ html, updatedAt }`, только с доступом к `consult-dash`; экран показывает его во встроенном окне (`srcdoc`, наш адрес — фильтры и выгрузка в Excel работают).
- Проверка: [consult.test.js](../server/test/consult.test.js).

## Legacy

Старые студии, контакты, статистика, сделки, аренда, дежурства, рейтинг,
бриф, рассрочки, без ПВ и источники — строки `legacy` в [catalog.js](../app/core/catalog.js).
Путь: каталог → [оболочка](../app/core/main.js) → [legacy.js](../app/core/legacy.js) → готовая сборка `app/legacy/`.
Допуск: ядро + [http.js](../server/src/http.js); связи отдельных файлов данных с разделами — `LEGACY_DATA` в каталоге.
Обновление данных не равнозначно изменению оболочки; сначала выяснить источник нужного раздела.
Минифицированные файлы целиком не читать и не редактировать. Проверка допусков — [core.test.js](../server/test/core.test.js).
Свои правки поверх разделов сборки — из [legacy.js](../app/core/legacy.js), по адресу раздела (классы сборки общие для разных разделов): «Контакты застройщиков» — [legacy-dev-contacts.js](../app/core/legacy-dev-contacts.js); «Подтверждённые сделки» — [legacy-deals.js](../app/core/legacy-deals.js): без подсказки под заголовком, при входе — вид «Карта» (пока сотрудник сам не выбрал другой), «Аналитика» — только роли `developer` (прячется кнопка, не данные).
Карты «Сделок» и «Аренды» — карта «Карты новостроек»: [legacy-maps.js](../app/core/legacy-maps.js) кладёт под карту Leaflet сборки окно [basemap.html](../app/core/basemap.html) (`karta/basemap.js` и `karta/style.css`: подложка, метро, тема, жесты и плавность, кнопки ± и «Метро»); метки, группы и всплывающие окна — сборки, точек ЖК карты там нет. Все жесты принимает окно; метки указатель пропускают, клик и наведение окно передаёт точкой (`pick`). Карта сборки встаёт в вид окна каждый кадр (внутренние `_move`/`_moveEnd` Leaflet 1.9), её плитки, своя нарисованная подложка (панель `base`) и кнопки ± сняты. Правка `karta/basemap.js` или `karta/style.css` меняет и эти карты.

## Если меняется общий блок

| Изменение | Кого проверить следующим |
|---|---|
| [catalog.js](../app/core/catalog.js) | Оболочка → legacyRole → допуски ядра → миграции стартовых галочек → structure/core tests |
| [ctx/core.js](../server/src/core.js) | Все серверные модули выше → HTTP → core/tours/structure tests |
| [ui.js](../app/core/ui.js) | Экраны, импортирующие изменённый помощник; поиск имени через rg → тексты ошибок → UI |
| [http.js](../server/src/http.js) | Все API и статические данные карты/сборки → core tests; транспорт не переносить в бизнес-модули |
| [schema.sql](../server/src/schema.sql) | Миграция для существующей базы → то же для MS SQL ([deploy/mssql](../deploy/mssql/schema.sql)) → модули, читающие таблицу → их тесты |
| [db/sqlite.js](../server/src/db/sqlite.js), [db/mssql.js](../server/src/db/mssql.js) | Все модули через ctx → db.test, все тесты ядра; при MS SQL — прогон с `PA_TEST_MSSQL` |
| [drops.js](../app/core/drops.js), [тема](../app/core/cube-theme.css) | Оболочка и встроенные окна → UI на ПК/телефоне, уменьшение движения |

Полная проверка — `node --test server/`; границы импортов — [module-boundaries.test.js](../server/test/module-boundaries.test.js).
Состояние и передача между Claude/Codex — [PROJECT_STATE.md](PROJECT_STATE.md), измерения — [AGENT_USAGE.md](AGENT_USAGE.md).
