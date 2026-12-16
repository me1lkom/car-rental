import { publicUrl } from '../storage/s3.js';
import type { Photo } from '../repositories/car-photos.repository.js';

export function gallery(photos: Photo[], fallback: string | null) {
    const primary = photos.find(photo => photo.is_primary);
    return {
        image_url: primary ? publicUrl(primary.object_key) : fallback,
        photos: photos.map(({ object_key, created_at, ...photo }) => ({
            ...photo, created_at: new Date(created_at).toISOString(), url: publicUrl(object_key)
        }))
    };
}

export function presentCar(row: any) {
    if (!row) return row;
    const { cover_key, photos, ...car } = row;
    if (photos) return { ...car, ...gallery(photos, car.image_url) };
    if (cover_key) car.image_url = publicUrl(cover_key);
    return car;
}
