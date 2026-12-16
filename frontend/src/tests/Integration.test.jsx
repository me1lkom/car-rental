import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { vi } from 'vitest'
import { api, daysBetween } from '../api'
import { inMoscow } from '../places'
import { rentalDetails } from '../extras'
import { CarCard } from '../components/CarCard'
import { FavoritesProvider } from '../hooks/useFavorites'
import { Booking } from '../pages/Booking'
import { payRental } from '../payment'

vi.mock('../api', async (original) => ({ ...await original(), api: vi.fn() }))

const car = { car_id: 7, brand: 'Toyota', price_per_day: 5000 }
const extras = [
  { extra_id: 2, code: 'booster', name: 'Бустер', pricing_type: 'per_day', price: 200 },
  { extra_id: 4, code: 'delivery', name: 'Доставка', pricing_type: 'fixed', price: 5000 },
  { extra_id: 5, code: 'return_delivery', name: 'Возврат по адресу', pricing_type: 'fixed', price: 5000 },
]
const places = {
  delivery: { lat: 55.76, lon: 37.61, address: 'Тверская, 12', time: '11:00' },
  return_delivery: { lat: 55.74, lon: 37.60, address: 'Остоженка, 6', time: '18:00' },
}

beforeEach(() => {
  localStorage.clear()
  api.mockReset()
})

test('Один день и три дня считаются включительно, разовые услуги не умножаются', () => {
  expect(daysBetween('2027-01-03', '2027-01-03')).toBe(1)
  const days = daysBetween('2027-01-03', '2027-01-05')
  expect(rentalDetails(extras, [2, 4, 5], places, days).total).toBe(10600)
  expect(rentalDetails(extras, [], places, days).fields).toEqual({ extras: [] })
  expect(rentalDetails(extras, [5], places, days).fields).toEqual({
    extras: [5], return_address: 'Остоженка, 6', return_time: '18:00',
  })
})

test('Контур МКАД исключает точки в углах старого прямоугольника', () => {
  expect(inMoscow(places.delivery)).toBe(true)
  expect(inMoscow({ lat: 55.9, lon: 37.4 })).toBe(false)
  expect(inMoscow({ lat: 55.76, lon: 37.86 })).toBe(false)
  expect(inMoscow({ lat: 55.56, lon: 37.6 })).toBe(false)
})

test('Нет адреса, дубли, неизвестная услуга и точка вне зоны блокируют оформление', () => {
  for (const ids of [[4], [2, 2], [99]]) expect(rentalDetails(extras, ids, {}, 3).error).toBeTruthy()
  expect(rentalDetails(extras, [5], {
    return_delivery: { ...places.return_delivery, lat: 56 },
  }, 3).error).toBeTruthy()
})

test('Карточки синхронно показывают серверную отметку и не повторяют запрос при двойном клике', async () => {
  localStorage.setItem('vela-user', JSON.stringify({ user_id: 1 }))
  let liked = false
  api.mockImplementation(async (path) => {
    if (path === '/auth/me') return { user_id: 1, favorite_cars: liked ? [car] : [] }
    liked = !liked
    return { car_id: 7, is_favorite: liked }
  })
  render(<MemoryRouter><FavoritesProvider><CarCard car={car} /><CarCard car={car} /></FavoritesProvider></MemoryRouter>)
  const button = screen.getAllByRole('button')[0]
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(button)
  fireEvent.click(button)
  await waitFor(() => expect(screen.getAllByLabelText('Убрать из избранного')).toHaveLength(2))
  expect(api.mock.calls.filter(([url]) => url === '/cars/favorite')).toEqual([['/cars/favorite', 'POST', { car_id: 7 }]])
})

test('POST аренды передаёт только даты, ID и выбранные адреса. Повтор оплаты не дублирует заявку', async () => {
  api.mockImplementation(async (url) => {
    if (url === '/cars/7') return car
    if (url === '/extras') return extras
    if (url === '/rentals') return { rental_id: 19, total_price: 25600, extras }
    if (url === '/payments') throw new Error('Payment service timeout')
    return {}
  })
  const entry = { pathname: '/booking/7', search: '?start=2027-01-03&end=2027-01-05&extras=2,4,5', state: { places } }
  render(<MemoryRouter initialEntries={[entry]}><Routes><Route path="/booking/:id" element={<Booking />} /></Routes></MemoryRouter>)
  await screen.findByText('Бустер × 3')
  fireEvent.click(screen.getByText('Подтвердить и оплатить'))
  fireEvent.click(await screen.findByText('Повторить оплату'))
  await waitFor(() => expect(api.mock.calls.filter(([url]) => url === '/payments')).toHaveLength(2))
  expect(api.mock.calls.filter(([url]) => url === '/rentals')).toEqual([['/rentals', 'POST', {
    car_id: 7, start_date: '2027-01-03', end_date: '2027-01-05', extras: [2, 4, 5],
    delivery_address: 'Тверская, 12', delivery_time: '11:00',
    return_address: 'Остоженка, 6', return_time: '18:00',
  }]])
})

test.each(['succeeded', 'canceled'])('При статусе %s ссылка оплаты не нужна', async (status) => {
  const navigate = vi.fn()
  api.mockResolvedValue({ status, confirmation_url: null })
  await payRental(7, navigate)
  expect(navigate).toHaveBeenCalledWith('/payment/return', { replace: true, state: { rentalId: 7 } })
})
