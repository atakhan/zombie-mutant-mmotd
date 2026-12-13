FROM python:3.12-slim

WORKDIR /app

COPY pyproject.toml config.json ./
COPY mmotd ./mmotd
COPY tests ./tests
COPY data ./data

ENV MMOTD_DATA_DIR=/app/data

RUN pip install --no-cache-dir -e ".[dev]"

EXPOSE 8765

CMD ["python", "-m", "mmotd", "--host", "0.0.0.0", "--port", "8765"]
