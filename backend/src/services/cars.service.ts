import {
    findCars,
    createCar as createCarRepository,
    findCarsById,
    updateCar as updateCarRepository,
    temporaryFindAllCars as temporaryFindAllCarsRepository,
    deleteCar as deleteCarRepository,
    restoreCar as restoreCarRepository,
    getCarAttributes as getCarAttributesRepository,
    findCarUnavailablePeriods as findCarUnavailablePeriodsRepository,
    getFavoriteCars as getFavoriteCarsRepository,
    addFavoriteCar as addFavoriteCarRepository,
    deleteFavoriteCar as deleteFavoriteCarRepository,
    findFavoriteCar as findFavoriteCarRepository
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

export async function createCar(car: NewCar) {
    return await createCarRepository(car);
}

export async function getCarById(id: number, includeDeleted = false) {
    return await findCarsById(id, includeDeleted);
}

export async function updateCar(id: number, updates: UpdateCar) {
    return await updateCarRepository(id, updates)
}

// временная функция до ролей
export async function temporaryFindAllCars() {
    return await temporaryFindAllCarsRepository();
}

// мягкое удаление
export async function deleteCar(id: number) {
    return await deleteCarRepository(id);
}

export async function restoreCar(id: number) {
    return await restoreCarRepository(id);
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


    const car = await findFavoriteCarRepository(user_id, car_id);

    if (car) {
        await deleteFavoriteCarRepository(user_id, car_id);
        return {
            ok: true,
            car_id,
            is_favorite: false
        } as const;
    }

    const checkCar = await findCarsById(car_id);

    if (!checkCar) {
        return {
            ok: false,
            reason: 'CAR_NOT_FOUND'
        } as const;
    }

    const cars = await getFavoriteCarsRepository(user_id);

    if (cars.length >= 10) {
        return {
            ok: false,
            reason: 'TOO_MANY_CARS_IN_FAVORITES'
        } as const;
    }

    await addFavoriteCarRepository(user_id, car_id);

    return {
        ok: true,
        car_id,
        is_favorite: true
    } as const;
}