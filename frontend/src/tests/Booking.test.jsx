import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { Booking } from '../pages/Booking'
import { vi } from 'vitest'

vi.mock('../api', () => ({
  api: vi.fn().mockResolvedValue({}),
  carImage: () => '/photo.jpg',
  carName: (c) => `${c.brand} ${c.model}`,
  formatPrice: (n) => n + ' ₽',
  formatDate: (d) => d,
  daysBetween: (a, b) => (a && b ? 2 : 0),
  translateError: (m) => m,
  readUser: () => null,
  clearUser: vi.fn(),
  canManage: () => false,
}))

vi.mock('../hooks/useCar', () => ({
  useCar: () => ({
    car: { car_id: 1, brand: 'Toyota', model: 'Camry', price_per_day: 5000 },
    periods: [],
    loading: false,
    error: '',
  }),
}))

function renderBooking(url) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/booking/:id" element={<Booking />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('Бронирование', () => {
  it('просит выбрать даты, если их нет в адресе', () => {
    renderBooking('/booking/1')
    expect(screen.getByRole('heading', { name: 'Даты не выбраны' })).toBeInTheDocument()
    expect(screen.getByText(/Вернитесь к машине/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'К машине' })).toBeInTheDocument()
  })

  it('показывает проверку заявки, если даты уже выбраны', () => {
    renderBooking('/booking/1?start=2026-12-20&end=2026-12-22')
    expect(screen.getByRole('heading', { name: 'Проверьте заявку' })).toBeInTheDocument()
    expect(screen.getByText('Получение')).toBeInTheDocument()
    expect(screen.getByText('Возврат')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Подтвердить и оплатить' })).toBeInTheDocument()
  })
})