#!/bin/sh
set -eu

COMPOSE_FILE="docker-compose.test.yml"
# Не останавливаем чужой стенд и не удаляем его volumes.
export COMPOSE_PROJECT_NAME="vela-integration-$(date +%s)-$$"

cleanup() {
    docker compose -f "$COMPOSE_FILE" down > /dev/null 2>&1
}

trap cleanup EXIT

echo "Сборка тестового окружения"

docker compose -f "$COMPOSE_FILE" build --quiet \
    backend-test payment integration-tests

echo "Запуск PostgreSQL и backend"

docker compose -f "$COMPOSE_FILE" up \
    -d --wait --no-build backend-test tunnel-gateway > /dev/null

echo "Запуск интеграционных тестов"

docker compose -f "$COMPOSE_FILE" run \
    --rm --no-deps integration-tests