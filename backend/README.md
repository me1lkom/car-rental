# VELA · основной API

Backend управляет каталогом, пользователями, арендой, дополнительными услугами, отзывами и аудитом. Он хранит данные в PostgreSQL и обращается к [платёжному сервису](../payment/README.md) для работы с ЮKassa.

## Первый запуск

Нужны Docker с Compose v2, POSIX-оболочка и OpenSSL. Для запуска в Docker локальная установка Node.js не требуется. Команды рассчитаны на пустую установку. Из корня репозитория выполните

```sh
cd backend
sh scripts/init-local.sh
docker compose up -d --build --wait backend payment
docker compose ps
```

Дальше все команды выполняются из `backend/`. Используйте [этот Compose](docker-compose.yml). Старый корневой файл оставлен для совместимости и не выполняет миграции.

Откройте [каталог](http://localhost:3000/cars), [Swagger UI](http://localhost:3000/docs) или [OpenAPI JSON](http://localhost:3000/openapi.json). Команда поднимает PostgreSQL 17, RustFS, API и payment. Туннель, клиент и мониторинг для этого не нужны. Для оплаты [настройте тестовый магазин](../payment/README.md#тестовый-магазин). Инструкция по запуску интерфейса находится в [README клиента](../frontend/README.md).

При первом старте PostgreSQL выполняет `db/01-schema.sql` и `db/02-seed.sql`. Backend запускает `node-pg-migrate` перед стартом API. При повторном запуске начальные SQL-файлы не исполняются. Если запуск прервался, проверьте `docker compose logs backend postgres payment`. Для остановки с сохранением данных используйте `docker compose down`.

### Если настройки уже есть

Скрипт [init-local.sh](scripts/init-local.sh) создаёт `backend/.env` и `payment/.env` со случайными паролями и общим внутренним токеном. Если хотя бы один файл существует, скрипт завершает работу до записи. Для существующей установки сверьте [backend/.env.example](.env.example) и [payment/.env.example](../payment/.env.example). Рабочие файлы `.env` в Git не добавляйте. После изменения настроек повторите команду запуска.

| Настройка | Назначение |
|---|---|
| `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_PORT` | Доступ к PostgreSQL. Для существующего тома сохраните исходные реквизиты |
| `DB_HOST`, `DATABASE_URL` | Для локального Node.js указывайте адрес и порт компьютера. В контейнере Compose подставляет имя `postgres` и порт 5432 |
| `JWT_SECRET_KEY`, `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_SECONDS` | Секрет подписи и два срока действия в секундах |
| `INTERNAL_SERVICE_TOKEN` | Одинаковое случайное значение в обоих сервисах |
| `PAYMENT_SERVICE_URL` | Адрес payment в сети Compose — `http://payment:3002`. Адрес возврата и туннель описаны в [инструкции payment](../payment/README.md) |
| `GRAFANA_ADMIN_PASSWORD` | Начальный пароль Grafana. Нужен при чтении Compose, скрипт создаёт его автоматически |

## Фотографии и туннель

[Контракты для frontend](../PHOTO_STORAGE_API.md) · [Реализация и проверка через Postman](../PHOTO_STORAGE_IMPLEMENTATION.md) · [Резервная копия](PHOTO_BACKUP.md)

При первой установке `init-local.sh` создаёт также два ключа RustFS. Для уже работающего проекта **до обновления** сохраните резервную копию и вручную добавьте отсутствующие строки в `backend/.env`. Сгенерируйте значения двух ключей через `openssl rand -hex 10` и `openssl rand -hex 20`. Существующие ключи и пароли не меняйте. Не переносите в .env текстовые заполнители.

| Переменная | Значение |
|---|---|
| S3_ACCESS_KEY, S3_SECRET_KEY | Две случайные строки для RustFS и SDK, только на сервере |
| S3_REGION | `us-east-1` |
| S3_BUCKET | `car-rental-public` — выделенный bucket проекта |
| S3_ENDPOINT | `http://127.0.0.1:9000` для Node.js на хосте. Compose подставляет `http://rustfs:9000` |
| S3_PUBLIC_URL | `http://localhost:9000/car-rental-public` либо HTTPS-адрес туннеля с тем же суффиксом |

Выполните `docker compose up -d --build --wait backend payment`. Проверьте `docker compose ps`, `curl -fsS http://127.0.0.1:9000/health` и `docker compose logs backend` (сообщение `Photo bucket ready`). Перед стартом API SDK создаёт bucket при отсутствии и задаёт ему политику публичного чтения префикса `cars/`. Не используйте bucket с посторонними политиками. Данные хранятся в `rustfs_data`, S3 слушает на loopback хоста, консоль отключена.

Для показа извне настройте [существующий туннель](../payment/README.md#уведомления-юkassa). Из backend выполните `docker compose --profile tunnel up -d --force-recreate --no-deps tunnel-gateway ngrok` после запуска backend и payment, если обновляете уже работающий туннель. Задайте `S3_PUBLIC_URL=https://<домен>/car-rental-public`, затем выполните `docker compose up -d --no-deps --force-recreate backend`. При смене домена поменяйте также адрес webhook в ЮKassa. Уже сохранённые ключи менять не нужно. Чтобы вернуться к локальным URL, верните исходное значение и пересоздайте backend.

Проверяйте публичную ссылку из карточки без cookies. Единственный туннель пропускает POST уведомления ЮKassa и GET/HEAD по пути фото без query. Остальные маршруты, включая административные, закрыты. Ссылки на фото остаются публичными при архивировании автомобиля. Секреты и документы клиентов в этот bucket не помещайте.

### Первый администратор и менеджер

1. В Swagger зарегистрируйте три учётные записи через `POST /auth/registration`. Для каждой задайте `name`, `surname`, уникальные `email` и `phone`, пароль от восьми символов. По умолчанию все получают роль `client`.
2. Укажите адреса первых двух аккаунтов в командах ниже. Пользователь БД `vela` и база `car_rental` соответствуют шаблону новой установки.

```sh
docker compose exec -T postgres psql -U vela -d car_rental -v email=admin@example.com -v role_name=admin < scripts/bootstrap-role.sql
docker compose exec -T postgres psql -U vela -d car_rental -v email=manager@example.com -v role_name=manager < scripts/bootstrap-role.sql
```

3. Войдите через `POST /auth/login` с email и паролем, затем проверьте `GET /auth/me`. Swagger на том же хосте передаёт cookies автоматически. Для одновременного показа ролей используйте отдельные профили браузера.

Скрипт назначает каждую роль только один раз и только активному клиенту. Он завершает его старые сессии и записывает `user.role_changed` в аудит одной транзакцией. Если `psql` сообщает `no rows returned`, проверьте адрес, блокировку профиля и наличие сотрудника этой роли. Третий аккаунт оставьте клиентом.

## Демонстрация аренды

1. Настройте [тестовую оплату и уведомления](../payment/README.md). Войдите в Swagger под клиентской учётной записью.
2. Выберите доступную машину через `GET /cars` и при необходимости услуги через `GET /extras`. Создайте аренду через `POST /rentals`. Передайте `rental_id` в `POST /payments` и завершите оплату.
3. Под учётной записью менеджера выполните по порядку `PATCH /rentals/{id}/confirm`, `PATCH /rentals/{id}/activate` и `PATCH /rentals/{id}/complete`.
4. Вернитесь в профиль клиента и отправьте отзыв через `POST /reviews`. После публикации сотрудником отзыв появится в `GET /cars/{id}/reviews`.

Для показа будущей аренды на отдельной демонстрационной базе задайте `RENTAL_DEMO_MODE=true` и выполните `docker compose up -d backend`. Вне `production` администратор сможет досрочно выдать и завершить будущую аренду или отменить активную. Такие операции отмечаются в аудите. После показа верните `false` и пересоздайте backend той же командой.

## Архитектура и диагностика

Оба сервиса используют TypeScript и Express. В backend запрос проходит через маршруты, контроллеры, сервисы и репозитории PostgreSQL. Zod проверяет входные данные. Изменения с аудитом и соответствующие записи журнала сохраняются одной транзакцией. Администратор читает `GET /audit`. Сотрудники могут смотреть историю отдельной аренды через `GET /rentals/{id}/history`.

Для мониторинга запустите `docker compose up -d loki alloy grafana`. Войдите как `admin` в [Grafana](http://127.0.0.1:3001). [Инструкция по дашбордам](observability/grafana/README.md) объясняет поиск по `X-Request-Id`.

## Локальная разработка и тесты

Для запуска API на компьютере нужны Node.js 22 и npm. Используйте этот вариант вместо контейнера backend. Для локальной проверки без платежей достаточно следующих команд после подготовки окружения.

```sh
docker compose stop backend
docker compose up -d --wait postgres rustfs
npm ci
npx tsx src/storage/init.ts
npm run dev
```

`predev` применяет миграции через `DATABASE_URL`. Для локальной оплаты запустите также [payment](../payment/README.md#запуск-без-контейнеров-приложений). Не запускайте две копии API на одном порту.

После `npm ci` доступны следующие проверки.

```sh
npx tsc --noEmit
npm run test:unit
npm run test:integration
```

Интеграционные тесты создают уникальный Compose-проект с отдельными PostgreSQL и RustFS в tmpfs, шлюзом и имитацией ЮKassa. После завершения останавливается только этот проект. В них входит сравнение методов и путей клиентских маршрутов с OpenAPI. Внутренний callback между сервисами исключён.

Для smoke-тестов на запущенном Docker-стенде задайте `SMOKE_EMAIL` и `SMOKE_PASSWORD` зарегистрированного тестового клиента в `backend/.env`. Затем выполните

```sh
docker compose --profile smoke run --rm --build smoke-tests
```
