import { withUpload } from '../middleware/photo-upload.js';
import { HttpError } from '../middleware/error-handler.js';
import { auditContext } from '../utils/audit-context.js';
import type { Request, Response } from 'express';
import {
    getCars as getCarsService,
    createCar as createCarService,
    getCarById as getCarByIdService,
    updateCar as updateCarService,
    temporaryFindAllCars as temporaryFindAllCarsService,
    deleteCar as deleteCarService,
    restoreCar as restoreCarService,
    getCarAttributes as getCarAttributesService,
    findCarUnavailablePeriods as findCarUnavailablePeriodsService,
    favoriteCar as favoriteCarService
} from '../services/cars.service.js';
import {
    createCarSchema,
    updateCarSchema,
    carsFilterSchema
} from '../schemas/cars.schema.js';
import { sendError } from '../middleware/error-handler.js';
import { checkId } from "../utils/check-id.js";


export async function getCars(req: Request, res: Response) {
    const result = carsFilterSchema.safeParse({
        ...req.query,
        deleted: 'false'
    });

    if (!result.success) {
        return sendError(res, 400, 'Invalid car filters', result.error.issues);
    }

    const cars = await getCarsService(result.data);

    res.status(200).json(cars);
}


export async function createCar(req: Request, res: Response) {
    if (req.is('multipart/form-data')) {
        const car = await withUpload(req, res, 'photos', files => {
            const data = { ...req.body };
            for (const name of ['year', 'body_type_id', 'drive_type_id', 'rental_class_id',
                'transmission_id', 'fuel_type_id', 'seats', 'doors', 'price_per_day']) {
                if (typeof data[name] === 'string' && /^\d+$/.test(data[name])) data[name] = Number(data[name]);
            }
            const result = createCarSchema.strict().safeParse(data);
            if (!result.success) throw new HttpError(400, 'Invalid car data', result.error.issues);
            return createCarService(result.data, auditContext(req), files);
        });
        return res.status(201).json(car);
    }
    const result = createCarSchema.safeParse(req.body);

    if (!result.success) {
        return sendError(res, 400, 'Invalid car data', result.error.issues);
    }

    const car = await createCarService(result.data, auditContext(req));

    res.status(201).json(car);
}

export async function getCarById(req: Request, res: Response) {
    const id = checkId(req.params.id);

    if (!id) {
        return sendError(res, 400, 'Invalid car id');
    }

    const car = await getCarByIdService(id);

    if (!car) {
        return sendError(res, 404, 'Car not found');
    }

    res.status(200).json(car);
}

export async function updateCar(req: Request, res: Response) {
    const id = checkId(req.params.id);

    if (!id) {
        return sendError(res, 400, 'Invalid car id');
    }

    const result = updateCarSchema.safeParse(req.body);

    if (!result.success) {
        return sendError(res, 400, 'Invalid data', result.error.issues);
    }

    if (Object.keys(result.data).length === 0) {
        return sendError(res, 400, 'No fields to update');
    }

    const car = await updateCarService(id, result.data, auditContext(req, 'optional'));

    if (!car) {
        return sendError(res, 400, 'Car not found');
    }

    res.status(200).json(car);
}


// временное получение ВСЕХ авто
export async function temporaryFindAllCars(req: Request, res: Response) {
    const cars = await temporaryFindAllCarsService();

    res.status(200).json(cars);
}


export async function deleteCar(req: Request, res: Response) {
    const id = checkId(req.params.id);

    if (!id) {
        return sendError(res, 400, 'Invalid car id');
    }

    const car = await deleteCarService(id, auditContext(req, 'required'));

    if (!car) {
        return sendError(res, 404, 'Car not found');
    }

    res.status(200).json(car);
}


export async function restoreCar(req: Request, res: Response) {
    const id = checkId(req.params.id);

    if (!id) {
        return sendError(res, 400, 'Invalid car id');
    }

    const car = await restoreCarService(id, auditContext(req));

    if (!car) {
        return sendError(res, 404, 'Car not found');
    }

    res.status(200).json(car);
}

export async function getCarAttributes(req: Request, res: Response) {
    const carAttributes = await getCarAttributesService();

    res.status(200).json(carAttributes)
}

export async function findCarUnavaliblePeriods(req: Request, res: Response) {
    const id = checkId(req.params.id);

    if (!id) {
        return sendError(res, 400, 'Invalid car id');
    }

    const result = await findCarUnavailablePeriodsService(id);

    if (!result.ok) {
        return sendError(res, 404, 'Car not found');
    }

    res.status(200).json({
        car_id: id,
        unavailable_periods: result.periods
    });
}

export async function getAdminCars(req: Request, res: Response) {
    const result = carsFilterSchema.safeParse(req.query);

    if (!result.success) {
        return sendError(
            res, 400, 'Invalid car filters',
            result.error.issues
        );
    }

    const cars = await getCarsService(result.data);

    return res.status(200).json(cars);
}

export async function getAdminCarById(req: Request, res: Response) {
    const id = checkId(req.params.id);

    if (!id) {
        return sendError(res, 400, 'Invalid car id');
    }

    const car = await getCarByIdService(id, true);

    if (!car) {
        return sendError(res, 404, 'Car not found');
    }

    return res.status(200).json(car);
}

export async function favoriteCar(req: Request, res: Response) {
    if (!req.user) {
        return sendError(res, 401, 'Lost you :(');
    }

    const user_id: number = req.user.user_id

    const car_id = checkId(req.body?.car_id)

    if (!car_id) {
        return sendError(
            res, 400, 'Invalid car id'
        );
    }
    const result = await favoriteCarService(user_id, car_id);

    if (!result.ok) {
        switch (result.reason) {
            case 'CAR_NOT_FOUND':
                return sendError(res, 404, 'Car not found');

            case 'TOO_MANY_CARS_IN_FAVORITES':
                return sendError(res, 409, 'Too many cars in favorites');

        }
    }

    return res.status(200).json({
        car_id: result.car_id,
        is_favorite: result.is_favorite
    });
}