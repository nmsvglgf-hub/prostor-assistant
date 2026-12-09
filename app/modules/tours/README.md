# Брокер-туры: полный путь

[Общая карта](../../../docs/MODULES.md#tours) · [контракт ядра](../../../docs/ARCHITECTURE.md#ядро-ctx)

[Каталог](../../core/catalog.js): `tours` и галочки → [оболочка](../../core/main.js) →
[экран](index.js) → [api()](../../core/ui.js) → [HTTP](../../../server/src/http.js) →
[модуль tours](../../../server/src/modules/tours.js) → ctx → SQLite → ответ → экран.
Серверный модуль подключает [core.js](../../../server/src/core.js).

| Действие | Обработчик / следующая связь |
|---|---|
| Список | `GET /api/tours` → `api.tours` → tours + tour_signups + users + tour_people (поле `sheet`: имена и явка всем, контакты организаторам) |
| Создать/изменить/отменить тур | `POST /api/tours`, `PATCH /api/tours/:id` → `createTour/updateTour` → проверка организатора → аудит |
| Google-план | [main.js](../../../server/src/main.js) при запуске и раз в час → `syncTours(csv)`: новые строки (и без даты — «в проработке») добавляются, ключ строки `sheet_key` не даёт дублей, правки в ассистенте не перезаписываются → аудит `tour.import` |
| Листы туров (архив участников) | там же: список листов со страницы htmlview (`sheetIndex`, листы с датой в названии) → CSV каждого → `syncTourLists`: лист привязывается к туру по дате и слову из ЖК (нет в плане — тур заводится из листа), участники пишутся в `tour_people` (телефон зашифрован); пустой или удалённый лист архив не стирает |
| Записаться/снять запись | `POST/DELETE /api/tours/:id/signup` → `signUp/leave` → транзакция; очередь вычисляется по порядку записи |
| Явка | `PUT /api/tours/:id/attendance/:user` → `attend` → организатор и дата тура → аудит |

Обратные связи: телефон приходит из [профиля](../profile/index.js) через общие users;
роли и доступ — из [центра управления](../control/index.js) и ctx.need.
Изменение лимита/очереди влияет на список и запись; изменение выдачи пользователей не должно раскрывать телефоны обычным сотрудникам.
Схема: [schema.sql](../../../server/src/schema.sql) ↔ [migrations.js](../../../server/src/migrations.js).
Проверка: [tours.test.js](../../../server/test/tours.test.js), общие [structure.test.js](../../../server/test/structure.test.js).
Вид (инфографика, вкладки, карточки, боковая панель) — классы `ig`/`tcard`/`drawer` из стилей сборки ПРОСТОРа, подключённых в app/index.html. Главная legacy может показывать ближайший тур прямо из Google-плана, а не из API туров.
