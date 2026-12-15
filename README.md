# VELA · аренда автомобилей

`backend/` обслуживает каталог, избранное, пользователей, аренды, дополнительные услуги, отзывы и аудит. `payment/` общается с ЮKassa. В `frontend/` находится клиентское приложение. Эта инструкция посвящена серверной части.

## Первый запуск

Нужны Docker с Compose v2, POSIX-оболочка и OpenSSL. Для запуска в Docker локальная установка Node.js не требуется. Команды рассчитаны на пустую установку. Из корня репозитория выполните

```sh
cd backend
sh scripts/init-local.sh
docker compose up -d --build --wait backend payment
docker compose ps
```

Дальше все команды выполняются из `backend/`. Используйте [этот Compose](backend/docker-compose.yml). Старый корневой файл оставлен для совместимости и не выполняет миграции.

Откройте [каталог](http://localhost:3000/cars), [Swagger UI](http://localhost:3000/docs) или [OpenAPI JSON](http://localhost:3000/openapi.json). Команда поднимает PostgreSQL 17, API и payment. Туннель, клиент и мониторинг для этого не нужны. Для оплаты отдельно настройте тестовый магазин.

При первом старте PostgreSQL выполняет `db/01-schema.sql` и `db/02-seed.sql`. Backend запускает `node-pg-migrate` перед стартом API. При повторном запуске начальные SQL-файлы не исполняются. Если запуск прервался, проверьте `docker compose logs backend postgres payment`. Для остановки с сохранением данных используйте `docker compose down`.

### Если настройки уже есть

Скрипт подготовки генерирует случайные пароли и единый внутренний токен, при наличии любого из двух файлов отказывается от записи. Для существующей установки сверьте [backend/.env.example](backend/.env.example) и [payment/.env.example](payment/.env.example). Рабочие файлы `.env` в Git не добавляйте. После изменения настроек повторите команду запуска.

| Настройка | Назначение |
|---|---|
| `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_PORT` | Доступ к PostgreSQL. Для существующего тома сохраните исходные реквизиты |
| `DB_HOST`, `DATABASE_URL` | Для локального Node.js указывайте адрес и порт компьютера. В контейнере Compose подставляет имя `postgres` и порт 5432 |
| `JWT_SECRET_KEY`, `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_SECONDS` | Секрет подписи и два срока действия в секундах |
| `INTERNAL_SERVICE_TOKEN` | Одинаковое случайное значение в обоих сервисах |
| `PAYMENT_SERVICE_URL`, `BACKEND_SERVICE_URL` | В сети Compose соответственно `http://payment:3002` и `http://backend:3000` |
| `GRAFANA_ADMIN_PASSWORD` | Начальный пароль Grafana. Нужен при чтении Compose, скрипт создаёт его автоматически |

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

1. В `payment/.env` задайте `YOOKASSA_SHOP_ID` и `YOOKASSA_SECRET_KEY` тестового магазина. В `backend/.env` задайте `PAYMENT_RETURN_URL` страницы возврата клиента и при необходимости `NGROK_AUTHTOKEN`. Перезапустите оба сервиса.
2. Для получения внешних уведомлений явно запустите `docker compose --profile tunnel up -d ngrok`. Узнайте HTTPS-адрес туннеля в панели ngrok. В ЮKassa укажите путь `/webhooks/yookassa` на этом адресе для событий `payment.succeeded` и `payment.canceled`. После показа выполните `docker compose stop ngrok`.
3. Клиент выбирает машину и услуги, создаёт `POST /rentals` и передаёт `rental_id` в `POST /payments`. Цена рассчитывается в backend. Открывайте ссылку только при `pending`. При `succeeded` или `canceled` переход по ссылке не требуется.
4. После оплаты сотрудник подтверждает заявку, выдаёт автомобиль и завершает аренду. Клиент оставляет отзыв через `POST /reviews`. После модерации он виден в `GET /cars/{id}/reviews`.

Для показа будущей аренды на отдельной демонстрационной базе задайте `RENTAL_DEMO_MODE=true` и выполните `docker compose up -d backend`. Вне `production` администратор сможет досрочно выдать и завершить будущую аренду или отменить активную. Такие операции отмечаются в аудите. После показа верните `false` и пересоздайте backend той же командой.

**Ограничения.** Отмена оплаченной аренды не запускает возврат денег. При потере уведомления backend сверяет незавершённые платежи с провайдером. Для `creating` старше 23 часов или без сохранённого адреса возврата требуется ручная сверка. Автоматический повтор создания отключается. Публичный туннель нужен только для внешних уведомлений.

## Архитектура и диагностика

Оба сервиса используют TypeScript и Express. В backend запрос проходит через маршруты, контроллеры, сервисы и репозитории PostgreSQL. Zod проверяет входные данные. Изменения с аудитом и соответствующие записи журнала сохраняются одной транзакцией. Администратор читает `GET /audit`. Сотрудники могут смотреть историю отдельной аренды через `GET /rentals/{id}/history`.

Для мониторинга запустите `docker compose up -d loki alloy grafana`. Войдите как `admin` в [Grafana](http://127.0.0.1:3001). [Инструкция по дашбордам](backend/observability/grafana/README.md) объясняет поиск по `X-Request-Id`.

## Локальная разработка и тесты

Для запуска API на компьютере нужны Node.js 22 и npm. Используйте этот вариант вместо контейнера backend. Для локальной проверки без платежей достаточно следующих команд после подготовки окружения.

```sh
docker compose stop backend
docker compose up -d --wait postgres
npm ci
npm run dev
```

`predev` применяет миграции через `DATABASE_URL`. Для проверки оплаты проще запустить оба сервиса в Compose. Не запускайте две копии API на одном порту.

После `npm ci` доступны следующие проверки.

```sh
npx tsc --noEmit
npm run test:unit
npm run test:integration
```

Интеграционные тесты создают отдельный стенд PostgreSQL с имитацией ЮKassa и удаляют его после завершения. В них входит сравнение методов и путей клиентских маршрутов с OpenAPI. Внутренний callback между сервисами исключён.

Для smoke-тестов на запущенном Docker-стенде задайте `SMOKE_EMAIL` и `SMOKE_PASSWORD` зарегистрированного тестового клиента в `backend/.env`. Затем выполните

```sh
docker compose --profile smoke run --rm --build smoke-tests
```
