.PHONY: dev down build logs test

dev:
	docker compose up --build

down:
	docker compose down

build:
	docker compose build

logs:
	docker compose logs -f

test:
	docker compose run --rm --no-deps server pytest -q
