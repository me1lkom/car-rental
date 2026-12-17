import { reasonCodes } from '../schemas/reviews.schema.js';

type Schema = Record<string, unknown>;
type ApiParameter = {
    name: string;
    in: 'path' | 'query';
    required?: boolean;
    schema: Schema;
    description?: string;
};
type EndpointOptions = {
    tag: 'Reviews' | 'Audit' | 'Auth' | 'Users' | 'Cars' | 'Rentals' | 'Payments' | 'Extras';
    summary: string;
    description?: string;
    security?: 'cookieAuth' | 'refreshCookie';
    parameters?: readonly ApiParameter[];
    body?: Schema;
    multipart?: Schema;
    response?: Schema;
    status?: 200 | 201 | 204;
    errors?: readonly number[];
};

const str = { type: 'string' };
const int = { type: 'integer' };
const positiveId = { type: 'integer', minimum: 1, maximum: 2147483647 };
const date = { type: 'string', format: 'date' };
const schemaRef = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const arrayOf = (items: Schema) => ({ type: 'array', items });
const objectOf = (properties: Record<string, unknown>, required?: string[]) => ({
    type: 'object',
    properties,
    ...(required ? { required } : {})
});
const body = (schema?: Schema, multipart?: Schema) => ({
    required: true,
    content: {
        ...(schema ? { 'application/json': { schema } } : {}),
        ...(multipart ? { 'multipart/form-data': { schema: multipart } } : {})
    }
});
const query = (name: string, schema: Schema, description?: string): ApiParameter => ({
    name, in: 'query', schema, ...(description ? { description } : {})
});
const idParameter: ApiParameter = {
    name: 'id', in: 'path', required: true, schema: positiveId,
    description: 'Числовой идентификатор'
};
const errorDescription: Record<number, string> = {
    400: 'Некорректные данные или параметры запроса',
    401: 'Авторизация отсутствует или недействительна',
    403: 'Недостаточно прав',
    404: 'Ресурс не найден',
    413: 'Превышен размер файла, число файлов или лимит multipart',
    415: 'Неверный формат или содержимое изображения',
    503: 'Все слоты загрузки заняты',
    502: 'Ошибка хранилища или сервиса оплаты',
    504: 'Истекло время ожидания сервиса оплаты',
    409: 'Конфликт данных или недопустимое действие'
};

function endpoint({
    tag, summary, description, security, parameters, body: requestSchema, multipart,
    response: responseSchema, status = 200, errors = []
}: EndpointOptions) {
    const responses: Record<string, unknown> = {
        [status]: {
            headers: { 'X-Request-Id': { schema: { type: 'string', format: 'uuid' } } },
            description: status === 204 ? 'Успешно, без тела ответа' : 'Успешный ответ',
            ...(responseSchema ? { content: { 'application/json': { schema: responseSchema } } } : {})
        }
    };
    for (const code of errors) {
        responses[code] = {
            description: errorDescription[code] ?? 'Ошибка запроса',
            content: { 'application/json': { schema: schemaRef('ApiError') } }
        };
    }
    return {
        tags: [tag], summary,
        ...(description ? { description } : {}),
        ...(security ? { security: [{ [security]: [] }] } : {}),
        ...(parameters ? { parameters } : {}),
        ...(requestSchema || multipart ? { requestBody: body(requestSchema, multipart) } : {}),
        responses
    };
}

const paymentLink = { type: 'string', format: 'uri', nullable: true };
const paymentStarted = objectOf({
    payment_id: positiveId, external_payment_id: { type: 'string', format: 'uuid' },
    status: { type: 'string', enum: ['pending', 'succeeded', 'canceled'] },
    confirmation_url: paymentLink
}, ['payment_id', 'external_payment_id', 'status', 'confirmation_url']);
const startPayment = endpoint({
    tag: 'Payments', summary: 'Начать или продолжить оплату своей аренды', security: 'cookieAuth',
    description: 'Переходить по confirmation_url только при pending. При succeeded или canceled ссылка равна null. ' +
        'После 502 или 504 можно повторить запрос с тем же rental_id. Для старого ключа возможен 409 до ручной сверки.',
    body: objectOf({ rental_id: positiveId }, ['rental_id']), response: paymentStarted,
    errors: [400, 401, 404, 409, 502, 504]
});

const reason = { type: 'string', minLength: 1, maxLength: 500, description: 'Причина без персональных данных' };
const reasonBody = objectOf({ reason }, ['reason']);
const auditPagination = [
    query('limit', { ...positiveId, maximum: 100, default: 50 }),
    query('offset', { type: 'integer', minimum: 0, default: 0 })
];
const changes = { type: 'object', additionalProperties: true, nullable: true };
const eventFields = {
    action: str, old_values: changes, new_values: changes,
    reason: { ...reason, nullable: true }, created_at: { type: 'string', format: 'date-time' }
};
const auditList = (entry: Schema) => objectOf({
    items: arrayOf(entry), pagination: objectOf({
        total: int, limit: int, offset: int, has_more: { type: 'boolean' }
    })
});

const rating = { type: 'integer', minimum: 1, maximum: 5 };
const reviewContent = { rating, comment: { ...str, minLength: 10, maxLength: 1000 } };
const reviewStatus = { ...str, enum: ['pending', 'published', 'rejected', 'hidden'] };
const version = { ...positiveId, description: 'Текущая версия отзыва. При конфликте 409 обновите данные.' };
const reasonCode = { ...str, enum: reasonCodes };
const reviewTimestamp = { ...str, format: 'date-time' };
const reviewBase = { review_id: positiveId, ...reviewContent };
const reviewParameters = [...auditPagination, query('status', reviewStatus)];
const securedReview = { tag: 'Reviews', security: 'cookieAuth' } as const;

function moderation(summary: string, requiresReason = false) {
    return { patch: endpoint({
        ...securedReview, summary, parameters: [idParameter],
        description: 'Самомодерация запрещена. Старая версия или неверный статус возвращают 409.',
        body: requiresReason
            ? objectOf({ version, reason_code: reasonCode, reason }, ['version', 'reason_code', 'reason'])
            : objectOf({ version }, ['version']),
        response: schemaRef('Review'), errors: [400, 401, 403, 404, 409]
    }) };
}

const extraFields = {
    name: { ...str, minLength: 1, maxLength: 100 },
    price: { ...int, minimum: 1, maximum: 200000 },
    pricing_type: { ...str, enum: ['fixed', 'per_day'] }
};
const extraCreate = { ...extraFields, code: { ...str, minLength: 1, maxLength: 32 } };
const extra = objectOf({ extra_id: positiveId, ...extraCreate }, ['extra_id', ...Object.keys(extraCreate)]);

const carProperties = {
    license_plate: { ...str, maxLength: 20, minLength: 1 },
    brand: { ...str, maxLength: 50, minLength: 1 },
    model: { ...str, maxLength: 50, minLength: 1 },
    year: int,
    body_type_id: positiveId,
    drive_type_id: positiveId,
    rental_class_id: positiveId,
    transmission_id: positiveId,
    fuel_type_id: positiveId,
    seats: { type: 'integer', minimum: 2, maximum: 9 },
    doors: { type: 'integer', minimum: 2, maximum: 6 },
    price_per_day: positiveId,
    status: { ...str, maxLength: 30, minLength: 1 },
    image_url: { ...str, maxLength: 255 },
    description: { ...str, maxLength: 500 }
};
const carFieldsRequired = [
    'license_plate', 'brand', 'model', 'year', 'body_type_id', 'drive_type_id',
    'rental_class_id', 'transmission_id', 'fuel_type_id', 'seats', 'doors',
    'price_per_day', 'status'
];
const binaryPhoto = { ...str, format: 'binary', description: 'JPEG, PNG или WebP до 10 МиБ, до 32 Мп, один кадр' };
const photoFiles = { ...arrayOf(binaryPhoto), minItems: 1, maxItems: 10 };
const photoId: ApiParameter = { ...idParameter, name: 'photoId' };
const galleryOptions = {
    tag: 'Cars', security: 'cookieAuth', response: schemaRef('CarGallery'),
    parameters: [idParameter, photoId], errors: [400, 401, 403, 404, 409]
} as const;
const uploadErrors = [400, 401, 403, 404, 409, 413, 415, 502, 503];
const rentalFields = {
    user_id: positiveId,
    car_id: positiveId,
    start_date: date,
    end_date: date,
    total_price: { type: 'integer', minimum: 0 }
};

const rentalAddress = { type: 'string', minLength: 1, maxLength: 500, nullable: true };
const rentalTime = { type: 'string', nullable: true, example: '09:15' };
const rentalRow = {
    rental_id: positiveId, ...rentalFields, status_id: positiveId,
    delivery_address: rentalAddress, delivery_time: { ...rentalTime, example: '09:15:00' },
    return_address: rentalAddress, return_time: { ...rentalTime, example: '19:30:00' },
    hold_expires_at: { type: 'string', nullable: true, format: 'date-time' },
    created_at: { type: 'string', format: 'date-time' }
};
const rentalQueryParameters = [
    query('rental_id', positiveId, 'ID аренды'),
    query('car_id', positiveId, 'ID автомобиля'),
    query('status', {
        type: 'string',
        example: 'pending,confirmed'
    }, 'Один или несколько статусов через запятую'),
    query('date_from', date, 'Начало периода поиска'),
    query('date_to', date, 'Конец периода поиска'),
    query('search', {
        type: 'string',
        minLength: 1,
        maxLength: 100
    }, 'Поиск по автомобилю, пользователю и ID аренды'),
    query('limit', {
        type: 'integer',
        minimum: 1,
        maximum: 100,
        default: 50
    }),
    query('offset', {
        type: 'integer',
        minimum: 0,
        default: 0
    })
];

const carQueryParameters = [
    query('car_id', positiveId),
    query('brand', str),
    query('model', str),
    query('year', positiveId),
    query('status', str),
    query('body_type_id', positiveId),
    query('drive_type_id', positiveId),
    query('rental_class_id', positiveId),
    query('transmission_id', positiveId),
    query('fuel_type_id', positiveId),
    query('seats', {
        type: 'integer', minimum: 2, maximum: 9
    }),
    query('doors', {
        type: 'integer', minimum: 2, maximum: 6
    }),
    query('search', {
        type: 'string', minLength: 1, maxLength: 100
    }, 'Поиск по марке, модели, госномеру, году и ID'),
    query('date_from', date, 'Дата начала аренды'),
    query('date_to', date, 'Дата окончания аренды'),
    query('limit', {
        type: 'integer', minimum: 1, maximum: 100, default: 20
    }),
    query('offset', {
        type: 'integer', minimum: 0, default: 0
    })
];

export const openapiDocument = {
    openapi: '3.0.3',
    info: {
        title: 'Car Rental API',
        version: '1.0.0',
        description: 'Документация backend системы аренды автомобилей. Аутентификация реализована через HTTP-only cookies.'
    },
    servers: [{ url: '/' }],
    tags: [
        { name: 'Reviews', description: 'Отзывы об автомобилях и модерация' },
        { name: 'Auth', description: 'Регистрация, вход и управление токенами' },
        { name: 'Users', description: 'Профили пользователей и администрирование' },
        { name: 'Cars', description: 'Каталог и управление автомобилями' },
        { name: 'Audit', description: 'Журнал изменений и история аренды' },
        { name: 'Extras', description: 'Дополнительные услуги' },
        { name: 'Payments', description: 'Оплата аренды' },
        { name: 'Rentals', description: 'Заявки, оплата и управление арендой' }
    ],
    components: {
        securitySchemes: {
            cookieAuth: { type: 'apiKey', in: 'cookie', name: 'access_token' },
            refreshCookie: { type: 'apiKey', in: 'cookie', name: 'refresh_token' }
        },
        schemas: {
            ApiError: objectOf({ error: str, details: arrayOf({ type: 'object', additionalProperties: true }) }, ['error']),
            UserCreate: objectOf({
                name: { type: 'string', minLength: 1, maxLength: 50 },
                surname: { type: 'string', minLength: 1, maxLength: 50 },
                email: { type: 'string', format: 'email', maxLength: 255 },
                phone: { type: 'string', minLength: 1, maxLength: 30 },
                password: { type: 'string', format: 'password', minLength: 8 }
            }, ['name', 'surname', 'email', 'phone', 'password']),
            UserUpdate: objectOf({
                name: { type: 'string', minLength: 1, maxLength: 50 },
                surname: { type: 'string', minLength: 1, maxLength: 50 },
                email: { type: 'string', format: 'email', maxLength: 255 },
                phone: { type: 'string', minLength: 1, maxLength: 30 }
            }),
            User: objectOf({
                user_id: positiveId, role: str,
                favorite_cars: arrayOf(objectOf({
                    car_id: positiveId, license_plate: str, brand: str, model: str, year: int
                })),
                name: str, surname: str,
                email: { type: 'string', format: 'email', maxLength: 255 },
                phone: str,
                created_at: { type: 'string', format: 'date-time' },
                blocked_at: { type: 'string', nullable: true, format: 'date-time' }
            }, ['user_id', 'name', 'surname', 'email', 'phone']),
            UserList: objectOf({
                items: arrayOf(schemaRef('User')),
                pagination: objectOf({
                    total: int,
                    limit: int,
                    offset: int,
                    has_more: { type: 'boolean' }
                }, ['total', 'limit', 'offset', 'has_more'])
            }, ['items', 'pagination']),
            Login: objectOf({
                email: { type: 'string', format: 'email', maxLength: 255 },
                password: { type: 'string', format: 'password', minLength: 8 }
            }, ['email', 'password']),
            PasswordChange: objectOf({
                currentPassword: { type: 'string', format: 'password', minLength: 8 },
                newPassword: { type: 'string', format: 'password', minLength: 8 }
            }, ['currentPassword', 'newPassword']),
            CarCreate: objectOf(carProperties, carFieldsRequired),
            AuditEntry: objectOf({
                ...eventFields, log_id: { type: 'string', pattern: '^[0-9]+$' },
                actor_type: str, actor_id: { ...int, nullable: true }, actor_role: { ...str, nullable: true },
                entity_type: str, entity_id: positiveId, request_id: { type: 'string', format: 'uuid' },
                metadata: changes
            }),
            CarUpdate: objectOf({ ...carProperties, reason }),
            Review: objectOf({
                ...reviewBase, status: reviewStatus, version,
                created_at: reviewTimestamp, updated_at: reviewTimestamp,
                published_at: { ...reviewTimestamp, nullable: true },
                moderated_at: { ...reviewTimestamp, nullable: true },
                reason_code: { ...reasonCode, enum: [...reasonCodes, null], nullable: true },
                reason: { ...reason, nullable: true },
                can_edit: { type: 'boolean', description: 'В ответах для автора' },
                moderated_by: { ...positiveId, nullable: true, description: 'Только при модерации' },
                author: objectOf({ user_id: positiveId, name: str }),
                car: objectOf({ car_id: positiveId, brand: str, model: str }),
                rental: objectOf({ rental_id: positiveId, start_date: date, end_date: date, duration_days: int })
            }),
            PublicReview: objectOf({
                ...reviewBase, published_at: reviewTimestamp, author: objectOf({ name: str }),
                rental: objectOf({
                    month: { ...int, minimum: 1, maximum: 12, description: 'Месяц начала аренды' },
                    year: int, duration_days: { ...int, description: 'Обе даты включены' }
                })
            }),
            CarPhoto: objectOf({
                id: positiveId, car_id: positiveId, url: { ...str, format: 'uri' },
                sort_order: { ...int, minimum: 0, maximum: 9 }, is_primary: { type: 'boolean' },
                created_at: { type: 'string', format: 'date-time' }
            }, ['id', 'car_id', 'url', 'sort_order', 'is_primary', 'created_at']),
            CarGallery: objectOf({
                image_url: { ...str, nullable: true },
                photos: { ...arrayOf(schemaRef('CarPhoto')), maxItems: 10 }
            }, ['image_url', 'photos']),
            Car: objectOf({
                average_rating: { type: 'number', nullable: true, description: 'Средняя оценка опубликованных отзывов' },
                reviews_count: int,
                car_id: positiveId,
                ...carProperties,
                image_url: { ...str, nullable: true, description: 'Главная фотография или старая ссылка' },
                photos: { ...arrayOf(schemaRef('CarPhoto')), maxItems: 10, description: 'В карточке, отсутствует в списке' },
                deleted_at: { type: 'string', format: 'date-time', nullable: true },
                body_type_name: str, drive_type_name: str, rental_class_name: str,
                transmission_name: str, fuel_type_name: str
            }, ['car_id', 'license_plate', 'brand', 'model', 'year']),
            CarList: objectOf({
                items: arrayOf(schemaRef('Car')),
                pagination: objectOf({
                    total: int,
                    limit: int,
                    offset: int,
                    has_more: { type: 'boolean' }
                }, ['total', 'limit', 'offset', 'has_more'])
            }, ['items', 'pagination']),
            CarAttributes: objectOf({
                body_types: arrayOf({ type: 'object', additionalProperties: true }),
                drive_types: arrayOf({ type: 'object', additionalProperties: true }),
                rental_classes: arrayOf({ type: 'object', additionalProperties: true }),
                transmissions: arrayOf({ type: 'object', additionalProperties: true }),
                fuel_types: arrayOf({ type: 'object', additionalProperties: true })
            }),
            RentalCreate: objectOf({
                car_id: positiveId, start_date: date, end_date: date,
                extras: { ...arrayOf(positiveId), uniqueItems: true },
                delivery_address: rentalAddress, delivery_time: rentalTime,
                return_address: rentalAddress, return_time: rentalTime
            }, ['car_id', 'start_date', 'end_date']),
            RentalUpdate: {
                ...objectOf({ car_id: positiveId, start_date: date, end_date: date, reason }, ['reason']),
                minProperties: 2,
                additionalProperties: false,
                description: 'Требуется успешный платёж на сумму аренды. Срок и сумма не меняются. ' +
                    'Нельзя передавать user_id и total_price. В ожидании и в процессе оплаты правки запрещены.'
            },
            RentalExtra: objectOf({
                extra_id: positiveId, code: str, name: str,
                price: { type: 'integer', minimum: 1, description: 'Текущий тариф справочника' },
                pricing_type: { type: 'string', enum: ['fixed', 'per_day'] }
            }),
            RentalCreated: objectOf({ ...rentalRow, extras: arrayOf(schemaRef('RentalExtra')) },
                ['rental_id', 'user_id', 'car_id', 'status_id', 'total_price', 'extras']),
            Rental: objectOf({
                can_review: { type: 'boolean', description: 'Для своей аренды в /rentals/my и /rentals/{id}' },
                review: { ...objectOf({ review_id: positiveId, version, status: reviewStatus, rating,
                    can_edit: { type: 'boolean' } }), nullable: true },
                rental_id: positiveId,
                start_date: date, end_date: date, total_price: int,
                extras: arrayOf(schemaRef('RentalExtra')),
                delivery_address: rentalAddress, delivery_time: { ...rentalTime, example: '09:15:00' },
                return_address: rentalAddress, return_time: { ...rentalTime, example: '19:30:00' },
                status_code: str,
                status_name: str,
                hold_expires_at: { type: 'string', nullable: true, format: 'date-time' },
                created_at: { type: 'string', format: 'date-time' },
                user: { type: 'object', additionalProperties: true },
                car: { type: 'object', additionalProperties: true }
            }, ['rental_id']),
            RentalStatusResult: objectOf({
                ok: { type: 'boolean', example: true },
                rental: objectOf(rentalRow, ['rental_id', 'status_id'])
            }, ['ok', 'rental']),
            RentalList: objectOf({
                items: arrayOf(schemaRef('Rental')),
                pagination: objectOf({
                    total: int, limit: int, offset: int, has_more: { type: 'boolean' }
                })
            })
        }
    },
    paths: {
        '/extras': {
            get: endpoint({ tag: 'Extras', summary: 'Список услуг', response: arrayOf(extra) }),
            post: endpoint({
                tag: 'Extras', summary: 'Создать услугу (manager/admin)', security: 'cookieAuth',
                body: objectOf(extraCreate, Object.keys(extraCreate)), response: extra,
                status: 201, errors: [400, 401, 403, 409]
            })
        },
        '/extras/{id}': {
            get: endpoint({ tag: 'Extras', summary: 'Услуга по ID', parameters: [idParameter],
                response: extra, errors: [400, 404] }),
            patch: endpoint({
                tag: 'Extras', summary: 'Изменить услугу (manager/admin)', security: 'cookieAuth',
                parameters: [idParameter], response: extra, errors: [400, 401, 403, 404],
                body: { ...objectOf(extraFields), minProperties: 1, additionalProperties: false }
            })
        },
        '/cars/favorite': {
            post: endpoint({
                tag: 'Cars', summary: 'Добавить в избранное или убрать из него', security: 'cookieAuth',
                description: 'Повторный запрос снимает отметку. Максимум 10 автомобилей.',
                body: objectOf({ car_id: positiveId }, ['car_id']),
                response: objectOf({ car_id: positiveId, is_favorite: { type: 'boolean' } }, ['car_id', 'is_favorite']),
                errors: [400, 401, 404, 409]
            })
        },
        '/payments': {
            post: { ...startPayment, responses: {
                ...startPayment.responses,
                201: { ...startPayment.responses[200]!, description: 'Создан платёж со ссылкой' },
                200: { ...startPayment.responses[200]!, description: 'Повтор или уже известен итог оплаты' }
            } }
        },
        '/payments/{id}': {
            get: endpoint({
                tag: 'Payments', summary: 'Статус своего платежа в базе VELA', security: 'cookieAuth',
                parameters: [idParameter], errors: [400, 401, 404],
                response: objectOf({
                    payment_id: positiveId, rental_id: positiveId, amount: int, currency: str,
                    status: { type: 'string', enum: ['creating', 'pending', 'succeeded', 'canceled'] },
                    confirmation_url: paymentLink, created_at: str, updated_at: str,
                    paid_at: { type: 'string', nullable: true }
                })
            })
        },
        '/cars/{id}/reviews': {
            get: endpoint({
                tag: 'Reviews', summary: 'Опубликованные отзывы об автомобиле',
                parameters: [idParameter, ...auditPagination, query('rating', rating),
                    query('sort', { ...str, enum: ['newest', 'oldest', 'rating_desc', 'rating_asc'], default: 'newest' })],
                response: auditList(schemaRef('PublicReview')), errors: [400, 404]
            })
        },
        '/reviews': {
            post: endpoint({
                ...securedReview, summary: 'Отправить отзыв на модерацию', status: 201,
                description: 'Один отзыв на свою завершённую аренду без ограничения срока. После создания аренда закрыта для правок.',
                body: objectOf({ rental_id: positiveId, ...reviewContent }, ['rental_id', 'rating', 'comment']),
                response: schemaRef('Review'), errors: [400, 401, 404, 409]
            }),
            get: endpoint({
                ...securedReview, summary: 'Все отзывы (manager/admin)',
                description: 'Для очереди укажите status=pending. Сначала идут самые ранние отправки.',
                parameters: [...reviewParameters, query('rating', rating), query('moderated_by', positiveId),
                    query('user_id', positiveId), query('car_id', positiveId), query('rental_id', positiveId)],
                response: auditList(schemaRef('Review')), errors: [400, 401, 403]
            })
        },
        '/reviews/my': {
            get: endpoint({ ...securedReview, summary: 'Мои отзывы', parameters: reviewParameters,
                response: auditList(schemaRef('Review')), errors: [400, 401] })
        },
        '/reviews/{id}': {
            get: endpoint({ ...securedReview, summary: 'Отзыв по ID (автор или manager/admin)',
                parameters: [idParameter], response: schemaRef('Review'), errors: [400, 401, 404] }),
            patch: endpoint({ ...securedReview, summary: 'Исправить свой отклонённый отзыв и отправить повторно',
                description: 'Передайте оба поля и текущую версию. Измените оценку или текст.',
                parameters: [idParameter], body: objectOf({ ...reviewContent, version }, ['rating', 'comment', 'version']),
                response: schemaRef('Review'), errors: [400, 401, 404, 409] })
        },
        '/reviews/{id}/publish': moderation('Опубликовать ожидающий отзыв (manager/admin)'),
        '/reviews/{id}/reject': moderation('Отклонить ожидающий отзыв (manager/admin)', true),
        '/reviews/{id}/hide': moderation('Скрыть публикацию (manager/admin)', true),
        '/reviews/{id}/restore': moderation('Восстановить скрытый отзыв (admin)'),
        '/reviews/{id}/history': {
            get: endpoint({ ...securedReview, summary: 'История отзыва (manager/admin)',
                parameters: [idParameter, ...auditPagination], errors: [400, 401, 403, 404],
                response: auditList(objectOf({ ...eventFields, actor: objectOf({ role: str, name: { ...str, nullable: true } }),
                    reason_code: { ...str, nullable: true }, comment_changed: { type: 'boolean', nullable: true } })) })
        },
        '/audit': {
            get: endpoint({
                tag: 'Audit', summary: 'Журнал действий (admin)', security: 'cookieAuth',
                description: 'Даты включительно по Москве. Сортировка от новых событий к старым.',
                parameters: [...auditPagination, query('actor_id', positiveId), query('actor_role', str),
                    query('actor_type', str), query('action', str), query('entity_type', str),
                    query('entity_id', positiveId), query('request_id', { type: 'string', format: 'uuid' }),
                    query('date_from', date), query('date_to', date)],
                response: auditList(schemaRef('AuditEntry')), errors: [400, 401, 403]
            })
        },
        '/audit/{id}': {
            get: endpoint({
                tag: 'Audit', summary: 'Запись журнала (admin)', security: 'cookieAuth',
                parameters: [{ ...idParameter, schema: { type: 'string', pattern: '^[1-9][0-9]*$' } }],
                response: schemaRef('AuditEntry'), errors: [400, 401, 403, 404]
            })
        },
        '/rentals/{id}/history': {
            get: endpoint({
                tag: 'Audit', summary: 'Рабочая история аренды (manager/admin)', security: 'cookieAuth',
                parameters: [idParameter, ...auditPagination], errors: [400, 401, 403, 404],
                response: auditList(objectOf({ ...eventFields, actor: objectOf({
                    role: str, name: { ...str, nullable: true }
                }) }))
            })
        },
        '/auth/registration': {
            post: endpoint({
                tag: 'Auth', summary: 'Регистрация пользователя', body: schemaRef('UserCreate'),
                response: schemaRef('User'), status: 201, errors: [400, 409]
            })
        },
        '/auth/login': {
            post: endpoint({
                tag: 'Auth', summary: 'Вход по email и паролю', body: schemaRef('Login'),
                response: schemaRef('User'),
                description: 'Устанавливает httpOnly cookies access_token и refresh_token.',
                errors: [400, 401]
            })
        },
        '/auth/me': {
            get: endpoint({
                tag: 'Auth', summary: 'Данные текущего пользователя', security: 'cookieAuth',
                response: { allOf: [schemaRef('User'), objectOf({
                    can_use_rental_demo: {
                        type: 'boolean',
                        description: 'Демодействия с арендой доступны только администратору вне production при RENTAL_DEMO_MODE=true.'
                    }
                }, ['can_use_rental_demo'])] }, errors: [401, 404]
            })
        },
        '/auth/refresh': {
            post: endpoint({
                tag: 'Auth', summary: 'Ротация токенов', security: 'refreshCookie',
                description: 'При успешном ответе 204 заменяются обе httpOnly cookies.',
                status: 204, errors: [401]
            })
        },
        '/auth/logout': {
            post: endpoint({
                tag: 'Auth', summary: 'Выход и отзыв refresh-сессии',
                description: 'Выполняет выход с помощью cookie refresh_token. Без неё тоже возвращает 204.',
                status: 204, errors: [401]
            })
        },
        '/users': {
            get: endpoint({
                tag: 'Users',
                summary: 'Список пользователей с фильтрацией и пагинацией (admin)',
                description: 'Возвращает пользователя независимо от состояния блокировки.',
                security: 'cookieAuth',
                parameters: [
                    query('user_id', positiveId, 'ID пользователя'),
                    query('role', {
                        type: 'string',
                        enum: ['client', 'manager', 'admin']
                    }, 'Роль пользователя'),
                    query('blocked', {
                        type: 'boolean'
                    }, 'Состояние блокировки'),
                    query('search', {
                        type: 'string',
                        minLength: 1,
                        maxLength: 100
                    }, 'Поиск по имени, фамилии, email, телефону и ID'),
                    query('limit', {
                        type: 'integer',
                        minimum: 1,
                        maximum: 100,
                        default: 50
                    }),
                    query('offset', {
                        type: 'integer',
                        minimum: 0,
                        default: 0
                    })
                ],
                response: schemaRef('UserList'),
                errors: [400, 401, 403]
            }),
            post: endpoint({
                tag: 'Users', summary: 'Создание пользователя (admin)', security: 'cookieAuth',
                body: schemaRef('UserCreate'), response: schemaRef('User'),
                status: 201, errors: [400, 401, 403, 409]
            })
        },
        '/users/{id}': {
            get: endpoint({
                tag: 'Users', summary: 'Пользователь по ID (admin)', security: 'cookieAuth',
                parameters: [idParameter], response: schemaRef('User'), errors: [400, 401, 403, 404]
            }),
            patch: endpoint({
                tag: 'Users', summary: 'Обновить свой профиль', security: 'cookieAuth',
                description: 'Проверяется право изменения собственного профиля (selfCheck).',
                parameters: [idParameter], body: schemaRef('UserUpdate'),
                response: schemaRef('User'), errors: [400, 401, 403, 404, 409]
            })
        },
        '/users/{id}/admin': {
            patch: endpoint({
                tag: 'Users', summary: 'Обновить пользователя (admin)', security: 'cookieAuth',
                parameters: [idParameter], body: schemaRef('UserUpdate'),
                response: schemaRef('User'), errors: [400, 401, 403, 404, 409]
            })
        },
        '/users/{id}/block': {
            patch: endpoint({
                body: reasonBody,
                tag: 'Users', summary: 'Заблокировать пользователя (admin)', security: 'cookieAuth',
                description: 'Последнего действующего администратора заблокировать нельзя (409).',
                parameters: [idParameter], response: schemaRef('User'), errors: [400, 401, 403, 404, 409]
            })
        },
        '/users/{id}/unblock': {
            patch: endpoint({
                description: 'Допускается необязательное поле reason в теле запроса.',
                tag: 'Users', summary: 'Разблокировать пользователя (admin)', security: 'cookieAuth',
                parameters: [idParameter], response: schemaRef('User'), errors: [400, 401, 403, 404]
            })
        },
        '/users/{id}/password': {
            patch: endpoint({
                tag: 'Users', summary: 'Сменить собственный пароль', security: 'cookieAuth',
                parameters: [idParameter], body: schemaRef('PasswordChange'),
                description: 'При успехе cookies очищаются.', status: 204,
                errors: [400, 401, 403, 404]
            })
        },
        '/cars': {
            get: endpoint({
                tag: 'Cars',
                summary: 'Каталог автомобилей',
                description: 'Возвращает только неудалённые автомобили. При передаче date_from и date_to возвращает автомобили, доступные на весь указанный период с учётом буфера между арендами.',
                parameters: carQueryParameters,
                response: schemaRef('CarList'),
                errors: [400]
            }),
            post: endpoint({
                tag: 'Cars', summary: 'Добавить автомобиль (manager/admin)', security: 'cookieAuth',
                body: schemaRef('CarCreate'), response: schemaRef('Car'), status: 201,
                multipart: objectOf({ ...carProperties, photos: photoFiles }, [...carFieldsRequired, 'photos']),
                description: 'JSON без файлов либо поля формы и повторяемое photos. Первый файл становится главным.',
                errors: uploadErrors
            })
        },
        '/cars/{id}/photos': {
            post: endpoint({ ...galleryOptions, parameters: [idParameter], summary: 'Добавить фото (manager/admin)',
                status: 201, multipart: objectOf({ photos: photoFiles }, ['photos']), errors: uploadErrors })
        },
        '/cars/{id}/photos/order': {
            patch: endpoint({ ...galleryOptions, parameters: [idParameter], summary: 'Полный порядок фото (manager/admin)',
                body: { ...objectOf({ photo_ids: { ...arrayOf(positiveId), uniqueItems: true, minItems: 1, maxItems: 10 } },
                    ['photo_ids']), additionalProperties: false } })
        },
        '/cars/{id}/photos/{photoId}': {
            put: endpoint({ ...galleryOptions, summary: 'Заменить файл (manager/admin)',
                multipart: objectOf({ photo: binaryPhoto }, ['photo']), errors: uploadErrors }),
            delete: endpoint({ ...galleryOptions, summary: 'Удалить фото (manager/admin)' })
        },
        '/cars/{id}/photos/{photoId}/primary': {
            patch: endpoint({ ...galleryOptions, summary: 'Выбрать главное фото (manager/admin)' })
        },
        '/cars/car-attributes': {
            get: endpoint({
                tag: 'Cars', summary: 'Справочники атрибутов автомобиля',
                response: schemaRef('CarAttributes')
            })
        },
        '/cars/temporaryAllCars': {
            get: endpoint({
                tag: 'Cars', summary: 'Все автомобили, включая удалённые (admin, временный маршрут)',
                security: 'cookieAuth', response: arrayOf(schemaRef('Car')), errors: [401, 403]
            })
        },
        '/cars/{id}': {
            get: endpoint({
                tag: 'Cars', summary: 'Автомобиль по ID', parameters: [idParameter],
                response: schemaRef('Car'), errors: [400, 404]
            }),
            patch: endpoint({
                tag: 'Cars', summary: 'Изменить автомобиль (manager/admin)', security: 'cookieAuth',
                parameters: [idParameter], body: schemaRef('CarUpdate'),
                response: schemaRef('Car'), errors: [400, 401, 403, 404, 409]
            }),
            delete: endpoint({
                body: reasonBody,
                tag: 'Cars', summary: 'Мягкое удаление автомобиля (admin)', security: 'cookieAuth',
                parameters: [idParameter], response: schemaRef('Car'), errors: [400, 401, 403, 404]
            })
        },
        '/cars/{id}/restore': {
            patch: endpoint({
                tag: 'Cars', summary: 'Восстановить удалённый автомобиль (admin)', security: 'cookieAuth',
                parameters: [idParameter], response: schemaRef('Car'), errors: [400, 401, 403, 404]
            })
        },
        '/cars/{id}/availability': {
            get: endpoint({
                tag: 'Cars', summary: 'Недоступные периоды автомобиля', parameters: [idParameter],
                response: objectOf({
                    car_id: positiveId,
                    unavailable_periods: arrayOf(objectOf({ start_date: date, end_date: date }))
                }, ['car_id', 'unavailable_periods']), errors: [400, 404]
            })
        },
        '/cars/admin': {
            get: endpoint({
                tag: 'Cars',
                summary: 'Управление автопарком (admin)',
                description: 'Возвращает все автомобили, включая удалённые.',
                security: 'cookieAuth',
                parameters: [
                    ...carQueryParameters,
                    query('deleted', {
                        type: 'boolean'
                    }, 'true — удалённые, false — неудалённые, без параметра — все')
                ],
                response: schemaRef('CarList'),
                errors: [400, 401, 403]
            })
        },
        '/cars/{id}/admin': {
            get: endpoint({
                tag: 'Cars',
                summary: 'Автомобиль по ID (admin)',
                description: 'Позволяет получать в том числе удалённые автомобили.',
                security: 'cookieAuth',
                parameters: [idParameter],
                response: schemaRef('Car'),
                errors: [400, 401, 403, 404]
            })
        },
        '/rentals': {
            get: endpoint({
                tag: 'Rentals',
                summary: 'Все аренды с фильтрацией и пагинацией (manager/admin)',
                description: 'Фильтрация по датам учитывает пересечение периодов аренды. Сортировка по убыванию ID.',
                security: 'cookieAuth',
                parameters: [
                    ...rentalQueryParameters,
                    query('user_id', positiveId, 'ID пользователя')
                ],
                response: schemaRef('RentalList'),
                errors: [400, 401, 403]
            }),
            post: endpoint({
                tag: 'Rentals', summary: 'Создать заявку на аренду', security: 'cookieAuth',
                body: schemaRef('RentalCreate'), response: schemaRef('RentalCreated'), status: 201,
                description: 'Начальный статус pending_payment. Даты включительны, между арендами нужен буфер 1 день. ' +
                    'Для delivery обязательны delivery_address и delivery_time, для return_delivery — return_address и return_time. ' +
                    'Время передаётся в формате ЧЧ:ММ. Без соответствующей услуги эти поля не сохраняются. ' +
                    'Сервер рассчитывает total_price с учётом разовых и посуточных услуг.',
                errors: [400, 401, 404, 409]
            })
        },
        '/rentals/my': {
            get: endpoint({
                tag: 'Rentals',
                summary: 'Мои аренды с фильтрацией и пагинацией',
                description: 'Возвращает только аренды авторизованного пользователя. Переданный user_id игнорируется.',
                security: 'cookieAuth',
                parameters: rentalQueryParameters,
                response: schemaRef('RentalList'),
                errors: [400, 401]
            })
        },
        '/rentals/{id}': {
            get: endpoint({
                tag: 'Rentals', summary: 'Аренда по ID', security: 'cookieAuth',
                description: 'Клиент видит только свою аренду; manager/admin могут смотреть чужие.',
                parameters: [idParameter], response: schemaRef('Rental'), errors: [400, 401, 404]
            })
        },
        '/rentals/{id}/confirm': {
            patch: endpoint({
                tag: 'Rentals', summary: 'Одобрить аренду (manager/admin)', security: 'cookieAuth',
                description: 'pending → confirmed', parameters: [idParameter],
                response: schemaRef('RentalStatusResult'), errors: [400, 401, 403, 404, 409]
            })
        },
        '/rentals/{id}/reject': {
            patch: endpoint({
                body: reasonBody,
                tag: 'Rentals', summary: 'Отклонить аренду (manager/admin)', security: 'cookieAuth',
                description: 'pending/confirmed → rejected', parameters: [idParameter],
                response: schemaRef('RentalStatusResult'), errors: [400, 401, 403, 404, 409]
            })
        },
        '/rentals/{id}/activate': {
            patch: endpoint({
                tag: 'Rentals', summary: 'Выдать автомобиль (manager/admin)', security: 'cookieAuth',
                description: 'confirmed → active. С даты начала по Москве. Исключение для admin в деморежиме.', parameters: [idParameter],
                response: schemaRef('RentalStatusResult'), errors: [400, 401, 403, 404, 409]
            })
        },
        '/rentals/{id}/complete': {
            patch: endpoint({
                tag: 'Rentals', summary: 'Завершить аренду (manager/admin)', security: 'cookieAuth',
                description: 'active → completed. С даты начала по Москве, в том числе досрочно. Исключение для admin в деморежиме.', parameters: [idParameter],
                response: schemaRef('RentalStatusResult'), errors: [400, 401, 403, 404, 409]
            })
        },
        '/rentals/{id}/cancel': {
            patch: endpoint({
                body: reasonBody,
                tag: 'Rentals', summary: 'Отменить аренду (manager/admin)', security: 'cookieAuth',
                description: 'pending_payment/pending/confirmed → cancelled. Из active только admin в деморежиме.',
                parameters: [idParameter], response: schemaRef('RentalStatusResult'),
                errors: [400, 401, 403, 404, 409]
            })
        },
        '/rentals/{id}/admin': {
            patch: endpoint({
                tag: 'Rentals', summary: 'Редактировать аренду (admin)', security: 'cookieAuth',
                description: 'pending и confirmed — перенос дат и замена автомобиля любого тарифа. ' +
                    'active — только замена автомобиля. completed — только до создания отзыва, без будущих дат и пересечений истории. Остальные статусы закрыты.',
                parameters: [idParameter], body: schemaRef('RentalUpdate'),
                response: schemaRef('RentalStatusResult'), errors: [400, 401, 403, 404, 409]
            })
        },
        '/rentals/{id}/manager': {
            patch: endpoint({
                tag: 'Rentals', summary: 'Редактировать аренду (manager/admin)', security: 'cookieAuth',
                description: 'Только pending и confirmed с неистёкшим сроком. Перенос дат или замена на авто с тем же текущим суточным тарифом.',
                parameters: [idParameter], body: schemaRef('RentalUpdate'),
                response: schemaRef('RentalStatusResult'), errors: [400, 401, 403, 404, 409]
            })
        }
    }
};
