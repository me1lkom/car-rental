import { auditContext } from '../utils/audit-context.js';
import type { Request, Response } from "express";
import {
    getRentals as getRentalsService,
    getMyRentals as getMyRentalsService,
    getRentalById as getRentalByIdService,
    createRental as createRentalService,
    confirmRental as confirmRentalService,
    rejectRental as rejectRentalService,
    activateRental as activateRentalService,
    completeRental as completeRentalService,
    cancelRental as cancelRentalService,
    updateRentalAdmin as updateRentalAdminService,
    updateRentalManager as updateRentalManagerService
} from '../services/rentals.service.js';
import { createRentalSchema, updateRentalSchema, rentalsFilterSchema } from '../schemas/rentals.schema.js';
import { sendError } from '../middleware/error-handler.js';
import { checkId } from "../utils/check-id.js";


// Получение аренд

export async function getRentals(req: Request, res: Response) {
    const validations = rentalsFilterSchema.safeParse(req.query);

    if (!validations.success) {
        return sendError(
            res, 400, 'Invalid query parameters',
            validations.error.issues
        );
    }
    const result = await getRentalsService(validations.data);

    return res.status(200).json(result);
}

export async function getMyRentals(req: Request, res: Response) {
    if (!req.user) {
        return sendError(res, 401, 'Ошибка авторизации');
    }

    const validations = rentalsFilterSchema.safeParse({
        ...req.query,
        user_id: String(req.user.user_id)
    });

    if (!validations.success) {
        return sendError(
            res, 400, 'Invalid query parameters',
            validations.error.issues
        );
    }

    const result = await getMyRentalsService(validations.data);

    return res.status(200).json(result);
}

export async function getRentalById(req: Request, res: Response) {
    if (!req.user) {
        return sendError(res, 401, 'Ошибка авторизации');
    }

    const user_id: number = req.user.user_id;
    const role = req.user.role;
    const rentalId = checkId(req.params.id);

    if (!rentalId) {
        return sendError(res, 400, 'Rental not found');
    }

    const result = await getRentalByIdService(rentalId, role, user_id);

    if (!result.ok) {
        if (result.reason === 'RENTAL_NOT_FOUND') {
            return sendError(res, 404, 'Rental not found');
        }
    }

    return res.status(200).json(result.rental);
}


// Создание аренды

export async function createRental(req: Request, res: Response) {
    if (!req.user) {
        return sendError(res, 401, 'Ошибка авторизации');
    }

    const validation = createRentalSchema.safeParse(req.body);

    if (!validation.success) {
        return sendError(res, 400, 'Invalid rental data', validation.error.issues);
    }

    const user_id = req.user.user_id
    const rental = validation.data

    const result = await createRentalService(
        user_id,
        rental,
        auditContext(req)
    )

    if (!result.ok) {
        if (result.reason === 'CAR_NOT_FOUND') {
            return sendError(res, 404, 'Car not found');
        }

        if (result.reason === 'CAR_UNAVAILABLE') {
            return sendError(res, 409, 'Car unavailable');
        }


        if (result.reason === 'DATES_UNAVAILABLE') {
            return sendError(res, 409, 'Selected dates are unavailable');
        }

        if (result.reason === 'EXTRA_NOT_FOUND') {
            return sendError(res, 404, 'Extra not found');
        }

        if (result.reason === 'DELIVERY_REQUIRED') {
            return sendError(res, 400, 'Delivery address and time are required');
        }

        if (result.reason === 'RETURN_REQUIRED') {
            return sendError(res, 400, 'Return address and time are required');
        }

        if (result.reason === 'PRICE_OVERFLOW') {
            return sendError(res, 400, 'Rental price is too large');
        }

        if (result.reason === 'INCORRECT_START_DATE') {
            return sendError(res, 400, 'Selected start date before now');
        }

    }

    return res.status(201).json(result.rental);
}


// Изменение аренды
type StatusChangeResult = Awaited<ReturnType<typeof confirmRentalService>>;

function handleStatusResponse(result: StatusChangeResult, res: Response) {
    if (!result.ok) {
        if (result.reason === 'RENTAL_NOT_FOUND') {
            return sendError(res, 404, 'Rental not found');
        }
        if (result.reason === 'INVALID_RENTAL_STATUS') {
            return sendError(res, 409, 'Invalid rental status transition');
        }
    }

    return res.status(200).json(result);
}

export async function confirmRental(req: Request, res: Response) {
    const rentalId = checkId(req.params.id);

    if (!rentalId) {
        return sendError(res, 400, 'Rental not found');
    }

    const result = await confirmRentalService(rentalId, auditContext(req));

    return handleStatusResponse(result, res);
}

export async function rejectRental(req: Request, res: Response) {
    const rentalId = checkId(req.params.id);

    if (!rentalId) {
        return sendError(res, 400, 'Rental not found');
    }

    const result = await rejectRentalService(rentalId, auditContext(req, 'required'));

    return handleStatusResponse(result, res);
}

export async function activateRental(req: Request, res: Response) {
    const rentalId = checkId(req.params.id);

    if (!rentalId) {
        return sendError(res, 400, 'Rental not found');
    }

    const result = await activateRentalService(rentalId, auditContext(req));

    return handleStatusResponse(result, res);
}

export async function completeRental(req: Request, res: Response) {
    const rentalId = checkId(req.params.id);

    if (!rentalId) {
        return sendError(res, 400, 'Rental not found');
    }

    const result = await completeRentalService(rentalId, auditContext(req));

    return handleStatusResponse(result, res);
}

export async function cancelRental(req: Request, res: Response) {
    const rentalId = checkId(req.params.id);

    if (!rentalId) {
        return sendError(res, 400, 'Rental not found');
    }

    const result = await cancelRentalService(rentalId, auditContext(req, 'required'));

    return handleStatusResponse(result, res);
}

async function updateRental(
    req: Request,
    res: Response,
    managerRestrictions: boolean
) {
    const rentalId = checkId(req.params.id);

    if (!rentalId) {
        return sendError(res, 400, 'Rental not found');
    }

    const updates = { ...req.body };
    delete updates.reason;
    const validation = updateRentalSchema.safeParse(updates);

    if (!validation.success) {
        return sendError(res, 400, 'Invalid rental data', validation.error.issues);
    }

    const result = managerRestrictions
        ? await updateRentalManagerService(rentalId, validation.data, auditContext(req, 'required'))
        : await updateRentalAdminService(rentalId, validation.data, auditContext(req, 'required'));

    if (result.ok) {
        return res.status(200).json(result);
    }

    switch (result.reason) {
        case 'RENTAL_NOT_FOUND':
            return sendError(res, 404, 'Rental not found');

        case 'CAR_NOT_FOUND':
            return sendError(res, 404, 'Car not found');

        case 'DURATION_CHANGE_NOT_ALLOWED':
            return sendError(res, 409, 'Rental duration cannot be changed');

        case 'PAYMENT_MISMATCH':
            return sendError(res, 409, 'Matching successful payment required');

        case 'CAR_RATE_MISMATCH':
            return sendError(res, 409, 'Replacement car must have the same daily rate');

        case 'INVALID_DATES':
            return sendError(res, 400, 'Invalid rental dates');

        case 'CAR_UNAVAILABLE':
            return sendError(res, 409, 'Car unavailable');

        case 'DATES_UNAVAILABLE':
            return sendError(res, 409, 'Dates unavailable');

        case 'RENTAL_EDIT_NOT_ALLOWED':
            return sendError(res, 409, 'Rental cannot be edited');
    }
}

export async function updateRentalAdmin(req: Request, res: Response) {
    return updateRental(req, res, false);
}

export async function updateRentalManager(req: Request, res: Response) {
    return updateRental(req, res, true);
}
