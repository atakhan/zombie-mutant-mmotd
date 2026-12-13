# Игровые объекты (Ops)

| Поле | Значение |
|---|---|
| **Версия** | 0.1 |
| **Дата** | 2026-12-13 |
| **Статус** | канон UI / данных |
| **Связь** | [`model-constructor.md`](./model-constructor.md); [`session-constructor.md`](./session-constructor.md); единицы см — [`world-view.md`](./world-view.md) |

---

## Зачем

Админ собирает **архетип** юнита/строения: габариты, боевые/экономические статы и ссылку на **модель** (риг).  
Создание мира только **выбирает** `*ObjectId` — без дублирования параметров.

Модель остаётся отдельным ассетом (`modelId`); один риг можно повесить на несколько объектов с разным HP/скоростью.

---

## Роли

| role | Слот в мире | Kind модели |
|---|---|---|
| `worker` | `workerObjectId` → snapshot `objects.human` | `worker` |
| `zombie` | `zombieObjectId` | `zombie` |
| `beacon` | `beaconObjectId` | `building` · `tower` |
| `outbreak` | `outbreakObjectId` | `building` · `tower` |
| `tower` | `towerObjectId` | `tower` · `building` |

---

## Поля

Общие: `id`, `name`, `role`, `modelId` (optional → глиф), `heightCm`, footprint (`widthCm` или `radiusCm` / `bodyRadiusCm`).

Габариты при save: кратны **10 см**, диапазон **10…2000 см** (проектная сетка; не путать с `measureStepCm` сессии).

| role | Статы |
|---|---|
| `worker` | визуал (+ model) |
| `zombie` | `hp`, `speed`, `beaconDamage` |
| `beacon` | `hp`, `territoryRadius` |
| `outbreak` | визуал (+ model) |
| `tower` | `cost`, `damage`, `range`, `fireIntervalSec` |

Хранение: `server/data/game_objects/<role>/<id>.json` (см. [`template-store.md`](./template-store.md)).  
WS (admin): `list_game_objects`, `save_game_object`, `delete_game_object`. На `admin_ok` — пуш `game_objects`.

Сиды: `gobj_worker` → `mtpl_worker`; `gobj_zombie` → `mtpl_zombie`; `gobj_beacon` → `mtpl_beacon`; `gobj_outbreak` / `gobj_tower` (модель опциональна).

---

## Клиент

`#screen-constructor` · режим **Objects**: лобби карточек + редактор (модель, габариты, статы, превью рига).  
Режим **Models** — только риг ([`model-constructor.md`](./model-constructor.md)).
