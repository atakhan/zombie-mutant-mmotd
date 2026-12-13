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
| `worldSize` | enum N×N **метров** | `16`…`8192` (степени 2); в симе сторона = N×100 см |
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

### 5. Экономика (партия)

HP маяка, радиус территории и стоимость башни — на **игровых объектах** ([`game-objects.md`](./game-objects.md)).

| Поле | Дефолт (ориентир) |
|---|---|
| `startingGold` | 30 |
| `incomePerSec` | 1 |
| `startingWorkers` | 3 |
| `expansionCost` | 10 |
| `expansionRadius` | 55 |

### 6. Угроза (A-018) — партия

HP/скорость/урон зомби — на объекте роли `zombie`.

| Поле | Дефолт |
|---|---|
| `enemiesPerAction` | 2 |
| `enemySpawnGapSec` | 0.4 |

### 7. Башни (партия)

Урон/дальность/скорострельность/cost — на объекте роли `tower`. Секция формы может быть пустой или скрытой; параметры приходят из `towerObjectId`.

### 8. Камера (клиент)

Высота = сколько **мировых единиц по вертикали** видно на экране (ортографический зум).

| Поле | Дефолт | Заметки |
|---|---|---|
| `cameraHeightMin` | 160 | нижняя граница ближайшего зума; ≥ 1. Клиент: факт. min = max(это, высота вьюпорта), т.е. 1 см ≈ 1 CSS-пиксель на самом близком зуме |
| `cameraHeightMax` | 12000 | желаемый дальний зум; > min. Эффективный max поднимается до высоты, при которой вся карта помещается во вьюпорт |
| `cameraHeightStart` | 720 | старт при входе; между min и max (snap к ближайшей ступени ×2) |

Уходит в snapshot сессии как `camera: { min, max, start }`. Колесо: ступень 0 = min, далее ×2 до высоты «вся карта на экране» (число ступеней динамическое). Зум держит в центре вычисляемый центр территории игрока; pan ограничен AABB территории + буфер в половину её площади.

### 9. Сетка отрисовки

Мировая линейная единица — **сантиметр**. Габариты объектов валидируются при сохранении игрового объекта (проектная сетка 10 см, 10…2000) — см. [`game-objects.md`](./game-objects.md).

| Поле | Дефолт | Заметки |
|---|---|---|
| `measureStepCm` | 10 | шаг **земли** в сессии (LOD); не режет объекты |

`measure.humanHeightCm` в snapshot — из выбранного `workerObjectId`.

### 10. Объекты

Только выбор готовых игровых объектов (без габаритов и статов в форме). См. [`game-objects.md`](./game-objects.md).

| Поле | Роль | Сид |
|---|---|---|
| `workerObjectId` | worker → `objects.human` | `gobj_worker` |
| `zombieObjectId` | zombie | `gobj_zombie` |
| `beaconObjectId` | beacon | `gobj_beacon` |
| `outbreakObjectId` | outbreak | `gobj_outbreak` |
| `towerObjectId` | tower (sim) | `gobj_tower` |

При `create_session` сервер резолвит объекты → `GameConfig` (HP/скорость/башни…) + snapshot `objects.*` + `session_models` (риг по `modelId`). Вид сверху: риг или глиф — [`world-view.md`](./world-view.md).

`tick_hz` в форму не входит (серверный NFR).

---

## Связанные документы

- Режимы клиента: [`client-modes.md`](./client-modes.md)
- Вид мира: [`world-view.md`](./world-view.md)
- ТЗ MVP: [`mvp/TZ.md`](./mvp/TZ.md)
- Дорожная карта: [`roadmap.md`](./roadmap.md)
