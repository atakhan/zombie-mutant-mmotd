# zombie-mutant-mmotd

Browser-based multiplayer online tower defense (MMOTD).

Канон: [`canon/mvp/TZ.md`](./canon/mvp/TZ.md) (ТЗ MVP) · [`canon/roadmap.md`](./canon/roadmap.md) (этапы и фичи).

## Стек MVP

| Слой | Технология |
|---|---|
| Сервер (источник истины) | Python 3.11+, `asyncio` + `websockets`, свой tick-симулятор |
| Клиент | TypeScript + Vite, Canvas 2D |
| TD | Вариант B — оборона на глобальной карте |

Движки не используются: симуляция и рендер схемы — свои.

## Быстрый старт (Docker)

Нужны Docker и Docker Compose.

```bash
make dev
```

Открой http://127.0.0.1:5173/.  
WebSocket: `ws://127.0.0.1:8765`.

### Вход: игрок и админ

На стартовом экране выбери режим:

| Режим | Что видно | Действия |
|---|---|---|
| **Player** | только `running` сессии | Join → играть |
| **Admin** | все сессии | Create / Start / Stop / Spectate (гость) |

Пароль админа: env `MMOTD_ADMIN_PASSWORD` (в Docker по умолчанию `admin`).  
Пример: `MMOTD_ADMIN_PASSWORD=secret make dev`.

Типичный прогон вдвоём: админ создаёт сессию → Start → два игрока Join в разных вкладках.

| Цель | Действие |
|---|---|
| `make dev` | `docker compose up --build` |
| `make down` | остановить стек |
| `make test` | pytest в контейнере `server` |
| `make logs` | логи |

Опционально в URL: `?name=Alice` или `?ws=ws://127.0.0.1:8765`.

Числа баланса — [`server/config.json`](./server/config.json).

### Локально без Docker

```bash
# сервер
cd server && python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]" && python -m mmotd

# клиент (другой терминал)
cd client && npm install && npm run dev
```

### Приёмка (§2 ТЗ v2.0)

1. Два клиента входят в одну сессию и видят два маяка на общей карте.
2. Пассивный доход капает; стройка expansion / tower только в своей зоне.
3. Каждая успешная стройка порождает врагов у очага (A-018); они идут по дороге к ближайшей базе.
4. Башни бьют врагов; прорыв бьёт маяк → база мертва.

### Тесты симуляции

```bash
cd server
source .venv/bin/activate
pytest -q
```

## Структура

```
server/mmotd/   # SessionHub, сессии, симуляция, WS
client/src/     # gate / lobby / canvas
canon/mvp/      # ТЗ
canon/roadmap.md
research/
```
