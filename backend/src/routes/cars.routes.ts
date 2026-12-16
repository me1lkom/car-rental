import * as photos from '../controllers/car-photos.controller.js';
import { published } from '../controllers/reviews.controller.js';
import { Router } from 'express';
import {
    getCars,
    createCar,
    getCarById,
    updateCar,
    temporaryFindAllCars,
    deleteCar,
    restoreCar,
    getCarAttributes,
    findCarUnavaliblePeriods,
    getAdminCars,
    getAdminCarById,
    favoriteCar
} from '../controllers/cars.controller.js';
import { checkAuth } from '../middleware/authenticate.js';
import { checkRole } from '../middleware/authorize.js';

const router = Router();

router.get('/', getCars);

// временное получение всех авто
router.get('/temporaryAllCars', checkAuth, checkRole('admin'), temporaryFindAllCars);

router.post('/', checkAuth, checkRole('manager', 'admin'), createCar);

router.get('/car-attributes', getCarAttributes)

router.get('/admin', checkAuth, checkRole('admin'), getAdminCars)

router.get('/:id/admin', checkAuth, checkRole('admin'), getAdminCarById)

const staff = checkRole('manager', 'admin');
router.post('/:id/photos', checkAuth, staff, photos.upload('add'));
router.patch('/:id/photos/order', checkAuth, staff, photos.reorder);
router.put('/:id/photos/:photoId', checkAuth, staff, photos.upload('replace'));
router.patch('/:id/photos/:photoId/primary', checkAuth, staff, photos.modify('primary'));
router.delete('/:id/photos/:photoId', checkAuth, staff, photos.modify('remove'));

router.get('/:id/reviews', published);
router.get('/:id', getCarById);

router.patch('/:id', checkAuth, checkRole('manager', 'admin'), updateCar);

// мягкое удаление. помечает в slq как удалённое
router.delete('/:id', checkAuth, checkRole('admin'), deleteCar)

router.patch('/:id/restore', checkAuth, checkRole('admin'), restoreCar)

router.get('/:id/availability', findCarUnavaliblePeriods)

router.post('/favorite', checkAuth, favoriteCar);

export default router;