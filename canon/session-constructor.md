# Конструктор игровой сессии (мира)

| Поле | Значение |
|---|---|
| **Версия** | 0.1 |
| **Дата** | 2026-12-13 |
| **Статус** | канон параметров Create Session |
| **Связь** | [`client-modes.md`](./client-modes.md) Ops; A-007; A-018; этап 8 roadmap |

---

## Поток

Ops (два столбца):

1. **Шаблоны** — полные пресеты правил; «Новый шаблон» / «Изменить» открывают конструктор в режиме сохранения шаблона; «Создать экземпляр» → `create_session` с `templateId`.
2. **Сессии** — экземпляры на диске/в памяти хаба; Start / Stop / Spectate / Delete; «Своя сессия…» — конструктор без шаблона.

Конструктор → Submit → либо `save_session_template`, либо `create_session` → сессия в статусе `created` (без автостарта) → Start отдельно.

### Шаблоны сессий (сервер)

Хранение: `server/data/session_templates.json` (диск, переживает рестарт — [`template-store.md`](./template-store.md)). WS (admin): `list_session_templates`, `save_session_template`, `delete_session_template`.  
У созданной сессии в summary: `templateId`, `templateName` (если порождена из шаблона).

### Шаблоны разделов (сервер)

У каждого блока формы (game / identity / slots / world / economy / threat / towers / camera / measure / objects) есть пресеты значений:

- **Save** — сохранить текущие поля раздела под именем (на сервере; то же имя в разделе перезаписывает);
- **Load** / выбор в списке — подставить values в форму;
- **Delete** — удалить пресет.

Хранение: `server/data/section_templates.json`. WS: `list_section_templates`, `save_section_template`, `delete_section_template` (только admin).

---

## Параметры формы

### 1. Игра

| Поле | Тип | Заметки |
|---|---|---|
| `name` | string | обязательно |
| `maxPlayers` | int ≥ 2 | |
| `outbreakCount` | int ≥ 1 | |
| `worldSize` | enum N×N | `16`…`8192` (степени 2) |
| `placement` | алгоритм | см. ниже |
| миникарта | UI | превью раскладки (не поле спеки) |

**Алгоритмы `placement` (v1):**

| id | Смысл |
|---|---|
| `symmetric` | симметрия относительно центра |
| `ring` | очаги по кольцу, маяки снаружи/внутри |
| `clustered` | очаги кучкой, базы дальше |
| `spread` | максимум взаимных дистанций |
| `seeded_random` | случайно по seed |

### 2. Идентичность

| Поле | Тип |
|---|---|
| `description` | string, optional |

### 3. Доступ

| Поле | Тип | Заметки |
|---|---|---|
| `access` | `public` \| `private` | |
| `joinCode` | string | обязателен, если `private` |

### 4. Сид

| Поле | Тип |
|---|---|
| `seed` | int \| null | optional; воспроизводимость |

Пока полный worldgen может отсутствовать: параметры **хранятся** в сессии; симулятор применяет то, что уже умеет.

### 5. Экономика

| Поле | Дефолт (ориентир) |
|---|---|
| `startingGold` | 30 |
| `incomePerSec` | 1 |
| `startingWorkers` | 3 |
| `beaconHp` | 100 |
| `beaconRadius` | 1000 (10 м) |
| `expansionCost` | 10 |
| `expansionRadius` | 55 |
| `towerCost` | 25 |

### 6. Угроза (A-018)

| Поле | Дефолт |
|---|---|
| `enemiesPerAction` | 2 |
| `enemySpawnGapSec` | 0.4 |
| `enemyHp` | 20 |
| `enemySpeed` | 60 |
| `enemyBeaconDamage` | 10 |

### 7. Башни

| Поле | Дефолт |
|---|---|
| `towerDamage` | 5 |
| `towerRange` | 90 |
| `towerFireIntervalSec` | 0.5 |

### 8. Камера (клиент)

Высота = сколько **мировых единиц по вертикали** видно на экране (ортографический зум).

| Поле | Дефолт | Заметки |
|---|---|---|
| `cameraHeightMin` | 160 | нижняя граница ближайшего зума; ≥ 1. Клиент: факт. min = max(это, высота вьюпорта), т.е. 1 см ≈ 1 CSS-пиксель на самом близком зуме |
| `cameraHeightMax` | 12000 | дальний зум; > min |
| `cameraHeightStart` | 720 | старт при входе; между min и max (snap к ближайшему шагу) |
| `cameraHeightSteps` | 5 | число дискретных уровней от min до max (включительно); ≥ 2 |

Уходит в snapshot сессии как `camera: { min, max, start, steps }`. Колесо двигает камеру по геометрической лестнице шагов.

### 9. Ед. измерения и масштаб

Мировая линейная единица — **сантиметр** на сетке с шагом (по умолчанию 10: 10, 20, …, 1010).

| Поле | Дефолт | Заметки |
|---|---|---|
| `measureStepCm` | 10 | шаг сетки, ≥ 1 |
| `measureMinCm` | 10 | ≥ шага, кратно шагу |
| `measureMaxCm` | 2000 | ≥ min |
| `humanHeightCm` | 170 | **обязательный ориентир** для остальных объектов |

### 10. Объекты

Габариты в см (на той же сетке) и **модель из Конструктора**. Snapshot: `measure`, `objects.{human,zombie,beacon,outbreak}` (`heightCm` / `widthCm`|`radiusCm` / `modelId`).  
Вид сверху: риг из `session_models`, если `modelId` задан; иначе диск по **ширине/радиусу**. См. [`world-view.md`](./world-view.md), [`model-constructor.md`](./model-constructor.md).

| Объект | Поля | Дефолт | Kind модели |
|---|---|---|---|
| человек | `humanWidthCm` (+ рост из §9), `humanModelId` | 50 × 170, пусто | `worker` |
| зомби | `zombieHeightCm`, `zombieWidthCm`, `zombieModelId` | 170 × 50, пусто | `zombie` |
| маяк | `beaconHeightCm`, `beaconBodyRadiusCm`, `beaconModelId` | 400 × 80, пусто | `building` · `tower` |
| очаг | `outbreakHeightCm`, `outbreakRadiusCm`, `outbreakModelId` | 250 × 160, пусто | `building` · `tower` |

`beaconBodyRadiusCm` — диск тела на карте; `beaconRadius` в экономике — территория.

`tick_hz` в форму не входит (серверный NFR).

---

## Связанные документы

- Режимы клиента: [`client-modes.md`](./client-modes.md)
- Вид мира: [`world-view.md`](./world-view.md)
- ТЗ MVP: [`mvp/TZ.md`](./mvp/TZ.md)
- Дорожная карта: [`roadmap.md`](./roadmap.md)
