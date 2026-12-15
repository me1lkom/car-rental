import { withTransaction } from '../db/transaction.js';
import type { AuditContext } from '../types/audit.js';
import { withAudit, diff } from './audit.service.js';
import {
    lockCar,
    findCars,
    createCar as createCarRepository,
    findCarsById,
    updateCar as updateCarRepository,
    temporaryFindAllCars as temporaryFindAllCarsRepository,
    deleteCar as deleteCarRepository,
    restoreCar as restoreCarRepository,
    getCarAttributes as getCarAttributesRepository,
    findCarUnavailablePeriods as findCarUnavailablePeriodsRepository,
    lockFavoriteOwner,
    addFavoriteCar,
    deleteFavoriteCar,
    clearCarFavorites,
    countFavorites
} from '../repositories/cars.repository.js';
import type { NewCar, UpdateCar, CarsFilter } from '../schemas/cars.schema.js';


export async function getCars(filters: CarsFilter) {
    const result = await findCars(filters);

    return {
        items: result.items,
        pagination: {
            total: result.total,
            limit: filters.limit,
            offset: filters.offset,
            has_more: filters.offset + result.items.length < result.total
        }
    };
}

const characteristics = [
    'license_plate', 'brand', 'model', 'year', 'body_type_id', 'drive_type_id',
    'rental_class_id', 'transmission_id', 'fuel_type_id', 'seats', 'doors'
];

export async function createCar(car: NewCar, ctx: AuditContext) {
    return withAudit(ctx, async (client, record) => {
        const created = await createCarRepository(car, client);
        record({ action: 'car.created', entity_id: created.car_id,
            new_values: diff({}, created, [...characteristics, 'price_per_day', 'status'])!.new_values });
        return created;
    });
}

export async function getCarById(id: number, includeDeleted = false) {
    return await findCarsById(id, includeDeleted);
}

export async function updateCar(id: number, updates: UpdateCar, ctx: AuditContext) {
    return withAudit(ctx, async (client, record) => {
        const before = await lockCar(id, client);
        const car = await updateCarRepository(id, updates, client);
        if (!car) return car;
        const price = diff(before, car, ['price_per_day']);
        const status = diff(before, car, ['status']);
        const changes = diff(before, car, characteristics);
        // Сам текст описания и URL могут содержать произвольные данные.
        const fields = ['description', 'image_url'].filter(key => before[key] !== car[key]);
        if (changes || fields.length) record({ action: 'car.updated', entity_id: id,
            ...changes, ...(fields.length ? { metadata: { changed_fields: fields } } : {}) });
        if (price) record({ action: 'car.price_changed', entity_id: id, ...price });
        if (status) record({ action: 'car.status_changed', entity_id: id, ...status });
        return car;
    });
}

// временная функция до ролей
export async function temporaryFindAllCars() {
    return await temporaryFindAllCarsRepository();
}

// мягкое удаление
export async function deleteCar(id: number, ctx: AuditContext) {
    return withAudit(ctx, async (client, record) => {
        const car = await deleteCarRepository(id, client);
        if (car) {
            await clearCarFavorites(id, client);
            record({ action: 'car.deleted', entity_id: id,
                old_values: { deleted_at: null }, new_values: { deleted_at: car.deleted_at } });
        }
        return car;
    });
}

export async function restoreCar(id: number, ctx: AuditContext) {
    return withAudit(ctx, async (client, record) => {
        const before = await lockCar(id, client);
        // Старые удаления до введения очистки могли оставить скрытые связи.
        if (before?.deleted_at) await clearCarFavorites(id, client);
        const car = await restoreCarRepository(id, client);
        if (before?.deleted_at && car) record({ action: 'car.restored', entity_id: id,
            old_values: { deleted_at: before.deleted_at }, new_values: { deleted_at: null } });
        return car;
    });
}

export async function getCarAttributes() {
    return await getCarAttributesRepository();
}

export async function findCarUnavailablePeriods(id: number) {

    const car = await getCarById(id);

    if (!car) {
        return {
            ok: false,
            reason: 'CAR_NOT_FOUND'
        } as const;
    }

    const periods = await findCarUnavailablePeriodsRepository(id);

    return {
        ok: true,
        periods
    } as const;
}

export async function favoriteCar(user_id: number, car_id: number) {
    return withTransaction(async client => {
        // Сначала машина, затем владелец. Удаление машины блокирует ту же строку.
        const car = await lockCar(car_id, client);
        if (!car || car.deleted_at) return { ok: false, reason: 'CAR_NOT_FOUND' } as const;

        await lockFavoriteOwner(user_id, client);
        if (await deleteFavoriteCar(user_id, car_id, client)) {
            return { ok: true, car_id, is_favorite: false } as const;
        }
        if (await countFavorites(user_id, client) >= 10) {
            return { ok: false, reason: 'TOO_MANY_CARS_IN_FAVORITES' } as const;
        }
        await addFavoriteCar(user_id, car_id, client);
        return { ok: true, car_id, is_favorite: true } as const;
    });
}
