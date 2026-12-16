#!/bin/sh
# Запуск из backend. Не перезаписывает существующие настройки.
set -eu
umask 077
set -C
for file in .env ../payment/.env; do
    if [ -e "$file" ]; then
        echo "Уже существует $file. Для существующей установки проверьте настройки вручную." >&2
        exit 1
    fi
done
token=$(openssl rand -hex 32)
db=$(openssl rand -hex 24)
jwt=$(openssl rand -hex 32)
grafana=$(openssl rand -hex 24)
s3_access=$(openssl rand -hex 10)
s3_secret=$(openssl rand -hex 20)
sed -e "s/^S3_ACCESS_KEY=$/S3_ACCESS_KEY=$s3_access/" \
    -e "s/^S3_SECRET_KEY=$/S3_SECRET_KEY=$s3_secret/" \
    -e "s/^DB_PASSWORD=$/DB_PASSWORD=$db/" \
    -e "s|^DATABASE_URL=.*|DATABASE_URL=postgresql://vela:$db@127.0.0.1:5432/car_rental|" \
    -e "s/^JWT_SECRET_KEY=$/JWT_SECRET_KEY=$jwt/" \
    -e "s/^GRAFANA_ADMIN_PASSWORD=$/GRAFANA_ADMIN_PASSWORD=$grafana/" \
    -e "s/^INTERNAL_SERVICE_TOKEN=$/INTERNAL_SERVICE_TOKEN=$token/" \
    .env.example > .env
sed "s/^INTERNAL_SERVICE_TOKEN=$/INTERNAL_SERVICE_TOKEN=$token/" ../payment/.env.example > ../payment/.env
echo 'Созданы backend/.env и payment/.env. Данные тестового магазина добавьте отдельно.'
