# Canon — канон MMOTD

Папка для **обязательных** текстов проекта: спецификации, конституция игры, правила поставки.

Отличие от `research/`: исследования ищут и спорят; `canon/` фиксирует то, **по чему уже можно строить**.

| Документ | Назначение |
|---|---|
| [roadmap.md](./roadmap.md) | Этапы и фичи реализации (от MVP к альфе) |
| [mvp/TZ.md](./mvp/TZ.md) | ТЗ MVP v2.0 (сеть + TD + база + A-018 спавн от действий) |
| [client-modes.md](./client-modes.md) | Режимы клиента: Shell → Lobby / Session / Ops |
| [session-constructor.md](./session-constructor.md) | Параметры конструктора сессии (Create Session) |
| [world-view.md](./world-view.md) | Вид мира: орто сверху, см, камера, глифы |
| [model-constructor.md](./model-constructor.md) | Конструктор моделек: примитивы, скелет, ключи |
| [game-objects.md](./game-objects.md) | Игровые объекты: статы + `modelId`; мир только выбирает id |
| [template-store.md](./template-store.md) | Диск: JSON шаблонов переживает рестарт |

Источник решения: [`research/02-solution-search/artifacts/S-002.md`](../research/02-solution-search/artifacts/S-002.md).  
Концепт-модель: [`research/01-concept/`](../research/01-concept/).
