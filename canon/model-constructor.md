# Конструктор моделек (Ops)

| Поле | Значение |
|---|---|
| **Версия** | 0.1 |
| **Дата** | 2026-12-13 |
| **Статус** | канон UI / данных |
| **Связь** | [`client-modes.md`](./client-modes.md); единицы см — [`world-view.md`](./world-view.md) |

---

## Зачем

Админ проектирует **риг** (кости, примитивы, клипы) отдельно от игровых объектов и конструктора сессии. Результат — ассет, на который ссылается игровой объект через `modelId` (см. [`game-objects.md`](./game-objects.md)).

Это не полноценный 3D-движок: орто-превью 2D (сбоку XZ / сверху XY), FK по иерархии костей, линейная интерполяция ключей.

---

## Сущности

| Сущность | Смысл |
|---|---|
| **Kind** | `worker` · `zombie` · `building` · `tower` |
| **Bone** | Кость скелета: локальный offset см + Euler °, `parentId` |
| **Primitive** | `box` · `sphere` · `cylinder` · `capsule`, привязан к кости, размеры см, цвет |
| **Clip** | Клип: `durationMs`, loop, треки по костям |
| **Key** | `t ∈ [0,1]` + Δ позиция/поворот относительно rest-позы кости |

Хранение: `server/data/models/<kind>/<id>.json` (см. [`template-store.md`](./template-store.md)). WS (admin): `list_model_templates`, `save_model_template`, `delete_model_template`. На `admin_ok` сервер пушит `model_templates`.

Примеры:
- `server/data/models/building/mtpl_beacon.json` — **Beacon**, ~400 см. Клипы: `idle`, `boot`, `pulse`, `hit`, `critical`, `death`.
- `server/data/models/worker/mtpl_worker.json` — **Worker**, ~170×50 см (каска, жилет, молоток). Клипы: `idle`, `walk`, `work`, `boot`, `hit`, `critical`, `death`.
- `server/data/models/zombie/mtpl_zombie.json` — **Zombie**, ~170×50 см (сутулость, рвань, челюсть, когти). Клипы: `idle`, `walk`, `attack`, `boot`, `hit`, `critical`, `death`.

---

## Клиент

`#screen-constructor` · `client/src/constructor/`:

1. **Лобби** — карточки всех моделек (фильтр по kind, сортировка), миниатюра с клипом `idle`.
2. **Редактор** — по клику на карточку: скелет, примитивы, ключи, превью.
