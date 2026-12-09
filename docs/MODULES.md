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
| [Профиль](../app/modules/profile/index.js) | [auth](#auth) — пароль/телефон | Только свой профиль | [core.test.js](../server/test/core.test.js) |
| [Центр управления](../app/modules/control/index.js) | [access](#access); вкладка источников — [сборка](#legacy) | Владелец; роли, сотрудники, галочки | [core.test.js](../server/test/core.test.js) |
| [Консоль](../app/modules/dev-console/index.js) | [users](#users) — сотрудники; [activity](#activity) — статистика | Доступ к dev-console; ограничения выдачи ролей | [core.test.js](../server/test/core.test.js) |
| [Брокер-туры](../app/modules/tours/index.js) | [Цепочка тура](../app/modules/tours/README.md) → [tours](#tours) | Организаторы создают; сотрудники записываются | [tours.test.js](../server/test/tours.test.js) |
| [Ипотечный калькулятор](../app/modules/calculator/index.js) | [Формулы и связи](../app/modules/calculator/README.md) → расчёт [mortgage.js](../app/core/mortgage.js) в ядре | Без сервера; условия в localStorage браузера | [mortgage.test.js](../server/test/mortgage.test.js) — сверка с calcus.ru |
| [Студия 3.0](../app/modules/studio/index.js) | [Карта студии](../app/modules/studio/README.md) → анкета/модель/движок | Проект в IndexedDB браузера, серверного сохранения нет | UI: сохранение, PNG, ZIP; [structure.test.js](../server/test/structure.test.js) проверяет подключение |
| [Карта новостроек](../app/modules/karta/index.js) | [Карта зависимостей](../app/modules/karta/README.md) → скрипты/фиды | Допуск к статическим данным через [http.js](../server/src/http.js) | [karta.test.js](../server/test/karta.test.js), UI карты |

## Сервер

Каждый модуль получает [ctx](ARCHITECTURE.md#ядро-ctx), возвращает `{ api, routes }` и подключается в [core.js](../server/src/core.js).
[http.js](../server/src/http.js) обслуживает `routes`. Таблицы ниже используются модулем, но не являются его приватной базой.
Схема и миграции: [schema.sql](../server/src/schema.sql) ↔ [migrations.js](../server/src/migrations.js).

### auth

[auth.js](../server/src/modules/auth.js) ← вход, профиль и оболочка (`/api/me`).
- API: `/api/auth/login`, `/code`, `/logout`, `/password`; `/api/me`, `/api/me/phone[/confirm]`.
- Следом: ctx для пользователей/шифрования/почты/допусков → `users`, `sessions`, `codes`; аудит через ctx.
- Связанные изменения: [клиент API](../app/core/ui.js), [почта](../server/src/mail.js), [crypto.js](../server/src/crypto.js).
- Проверка: [core.test.js](../server/test/core.test.js), [mail.test.js](../server/test/mail.test.js).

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
- API: `POST /api/track`, `GET /api/dev/stats`, `GET /api/dev/users/:id`.
- Следом: ctx.modulesOf/need/cleanup/tx → `events`, `events_daily`, `users`.
- Связанные изменения: [маскирование подписей](../app/core/ui.js); не отправлять личные данные в кликах.
- Проверка: [core.test.js](../server/test/core.test.js), [structure.test.js](../server/test/structure.test.js).

### tours

[tours.js](../server/src/modules/tours.js) ← [экран и цепочка тура](../app/modules/tours/README.md).
- API: `GET/POST /api/tours`, `PATCH /api/tours/:id`, `POST/DELETE /api/tours/:id/signup`, `PUT /api/tours/:id/attendance/:user`.
- Следом: ctx.need/tx/audit/cipher/now → `tours`, `tour_signups`, чтение `users`. Google-план и листы туров (участники → `tour_people`) подтягивает [main.js](../server/src/main.js) → `syncTours`, `syncTourLists` при запуске и раз в час.
- Связанные изменения: телефон из [профиля](../app/modules/profile/index.js); роль и галочки из [access](#access).
- Проверка: [tours.test.js](../server/test/tours.test.js); схема/миграции — также [structure.test.js](../server/test/structure.test.js).

### presentations

[presentations.js](../server/src/modules/presentations.js) ← [present.js и share.html карты](../app/modules/karta/README.md).
- API: `POST /api/karta/presentations` (вход + раздел карты; предел тела 4 МБ — планировки; не больше 200 подборок в сутки от сотрудника), `GET /api/karta/p/:id` — **без входа**, по ключу ссылки.
- Следом: ctx.need/run/one/cipher/now → `presentations` (снимок лотов по белому списку полей, срок 90 дней).
- Проверка: [presentations.test.js](../server/test/presentations.test.js); UI — подборка в карте, ссылка, PDF.

## Legacy

Главная, старые студии, КВ, контакты, статистика, сделки, аренда, дежурства, рейтинг,
бриф, рассрочки, без ПВ, консультации и источники — строки `legacy` в [catalog.js](../app/core/catalog.js).
Путь: каталог → [оболочка](../app/core/main.js) → [legacy.js](../app/core/legacy.js) → готовая сборка `app/legacy/`.
Допуск: ядро + [http.js](../server/src/http.js); связи отдельных файлов данных с разделами — `LEGACY_DATA` в каталоге.
Обновление данных не равнозначно изменению оболочки; сначала выяснить источник нужного раздела.
Минифицированные файлы целиком не читать и не редактировать. Проверка допусков — [core.test.js](../server/test/core.test.js).

## Если меняется общий блок

| Изменение | Кого проверить следующим |
|---|---|
| [catalog.js](../app/core/catalog.js) | Оболочка → legacyRole → допуски ядра → миграции стартовых галочек → structure/core tests |
| [ctx/core.js](../server/src/core.js) | Все шесть серверных модулей выше → HTTP → core/tours/structure tests |
| [ui.js](../app/core/ui.js) | Экраны, импортирующие изменённый помощник; поиск имени через rg → тексты ошибок → UI |
| [http.js](../server/src/http.js) | Все API и статические данные карты/сборки → core tests; транспорт не переносить в бизнес-модули |
| [schema.sql](../server/src/schema.sql) | Миграция для существующей базы → модули, читающие таблицу → их тесты |
| [drops.js](../app/core/drops.js), [тема](../app/core/cube-theme.css) | Оболочка и встроенные окна → UI на ПК/телефоне, уменьшение движения |

Полная проверка — `node --test server/`; границы импортов — [module-boundaries.test.js](../server/test/module-boundaries.test.js).
Состояние и передача между Claude/Codex — [PROJECT_STATE.md](PROJECT_STATE.md), измерения — [AGENT_USAGE.md](AGENT_USAGE.md).
