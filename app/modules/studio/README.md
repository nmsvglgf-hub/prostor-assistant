# Студия сторис (бывшая 3.0)

[Общая карта](../../../docs/MODULES.md#экраны) · [границы ядра](../../../docs/ARCHITECTURE.md#контракты-и-границы)

| Задача → вход | Следующий блок | Хранилище / результат |
|---|---|---|
| Открытие раздела: [index.js](index.js) | iframe [page.html](page.html) → [app.js](app.js); учёт кликов через core/track | Окно студии |
| Поля и предпросмотр: [app.js](app.js) | [model.js](model.js) → [promo-renderer.js](engine/promo-renderer.js) / [story-generator.js](engine/story-generator.js) | Макеты в DOM |
| Автосохранение: app.js `snapshot`/таймер/pagehide | [storage.js](storage.js): `loadProject/saveProject` | IndexedDB `prostor-studio3`, store `projects`, ключ `current` |
| Ипотека/рассрочка/скидка: [model.js](model.js) | [story-calc.js](engine/story-calc.js) | Расчёт в макете; серверного расчёта нет |
| PNG истории: app.js `slideToImage` | [story-generator.js](engine/story-generator.js) → библиотека снимка DOM | PNG в браузере |
| PNG промо: app.js `preparePromo/renderPromo` | [promo-renderer.js](engine/promo-renderer.js) | PNG в браузере |
| ZIP: [app.js](app.js) | PNG слайдов → [story-zip.js](engine/story-zip.js) | ZIP в браузере |
| Проверка перед экспортом | [story-audit.js](engine/story-audit.js) ↔ [story-generator.js](engine/story-generator.js) | Ошибки/предупреждения |

Оформление макетов — [DESIGN.md](DESIGN.md) («Чертёж и свет»); оформление редактора — общий облик «Реестр» ([../../../DESIGN.md](../../../DESIGN.md)).

Обратные связи: модель влияет и на промо, и на историю; сохранение связано с формой, восстановлением и историей отмены.
`story-generator.js` и аудит имеют существующий взаимный импорт; не убирать его без отдельного анализа.
Движок большой: сначала поиск имени функции и её вызовов. Шрифты, изображения и `modern-screenshot.js` не читать без причины.
Общие UI-помощники берутся из [ui.js](../../core/ui.js), анимации — из [drops.js](../../core/drops.js).

Проверка: `node --test server/`; в UI — восстановление проекта после перезагрузки, промо/история,
PNG/ZIP, отсутствие обязательного поля, светлая/тёмная тема и телефон. Автотесты ядра не проверяют качество PNG.
Серверного сохранения проекта нет: задача на общий доступ потребует отдельно спроектированного API/прав/миграции.
