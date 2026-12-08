# Брокер-туры: полный путь

[Общая карта](../../../docs/MODULES.md#tours) · [контракт ядра](../../../docs/ARCHITECTURE.md#ядро-ctx)

[Каталог](../../core/catalog.js): `tours` и галочки → [оболочка](../../core/main.js) →
[экран](index.js) → [api()](../../core/ui.js) → [HTTP](../../../server/src/http.js) →
[модуль tours](../../../server/src/modules/tours.js) → ctx → SQLite → ответ → экран.
Серверный модуль подключает [core.js](../../../server/src/core.js).

| Действие | Обработчик / следующая связь |
|---|---|
| Список | `GET /api/tours` → `api.tours` → tours + tour_signups + users |
| Создать/изменить/отменить тур | `POST /api/tours`, `PATCH /api/tours/:id` → `createTour/updateTour` → проверка организатора → аудит |
| Перенос из Google-таблицы | кнопка организатора читает CSV плана → `POST /api/tours/import` → `importTours`: прошедшие тоже, дубли (дата + ЖК) и строки без даты пропускаются → аудит |
| Записаться/снять запись | `POST/DELETE /api/tours/:id/signup` → `signUp/leave` → транзакция; очередь вычисляется по порядку записи |
| Явка | `PUT /api/tours/:id/attendance/:user` → `attend` → организатор и дата тура → аудит |

Обратные связи: телефон приходит из [профиля](../profile/index.js) через общие users;
роли и доступ — из [центра управления](../control/index.js) и ctx.need.
Изменение лимита/очереди влияет на список и запись; изменение выдачи пользователей не должно раскрывать телефоны обычным сотрудникам.
Схема: [schema.sql](../../../server/src/schema.sql) ↔ [migrations.js](../../../server/src/migrations.js).
Проверка: [tours.test.js](../../../server/test/tours.test.js), общие [structure.test.js](../../../server/test/structure.test.js).
Google-план — только ссылка для чтения; главная legacy может показывать данные из него, а не из нового API туров.
