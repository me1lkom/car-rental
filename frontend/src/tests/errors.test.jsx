import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { Home } from '../pages/Home'
import { Car } from '../pages/Car'
import { Account } from '../pages/Account'
import { vi } from 'vitest'

vi.mock('../api', () => ({
  api: vi.fn(),
  readUser: () => null,
  clearUser: vi.fn(),
  saveUser: vi.fn(),
  canManage: () => false,
  carImage: () => '/photo.jpg',
  carName: (c) => `${c.brand} ${c.model}`,
  formatPrice: (n) => n + ' ₽',
  formatDate: (d) => d,
  translateError: (m) => m,
  rentalStatus: () => '',
}))

import { api } from '../api'

describe('Обработка ошибок', () => {
  beforeEach(() => api.mockReset())

  it('каталог показывает ошибку при сбое сети', async () => {
    api.mockImplementation((url) => {
      if (String(url).includes('/cars')) return Promise.reject(new Error('Failed to fetch'))
      return Promise.resolve(null)
    })
    render(<MemoryRouter><Home /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Ошибка сервера' })).toBeInTheDocument()
    expect(screen.getByText(/Каталог временно недоступен/i)).toBeInTheDocument()
  })

  it('карточка машины показывает ошибку, если машина не загрузилась', async () => {
    api.mockImplementation((url) => {
      if (String(url).includes('/cars/')) return Promise.reject(new Error('Unauthorized'))
      return Promise.resolve(null)
    })
    render(
      <MemoryRouter initialEntries={['/cars/1']}>
        <Routes>
          <Route path="/cars/:id" element={<Car />} />
        </Routes>
      </MemoryRouter>
    )
    expect(await screen.findByRole('heading', { name: 'Не удалось загрузить машину' })).toBeInTheDocument()
  })

  it('кабинет показывает ошибку при сбое запроса заявок', async () => {
    api.mockImplementation((url) => {
      if (String(url).includes('/auth/me')) {
        return Promise.resolve({ name: 'Иван', surname: 'Иванов', email: 'ivan@test.com' })
      }
      if (String(url).includes('/rentals/my')) return Promise.reject(new Error('Network error'))
      return Promise.resolve(null)
    })
    render(<MemoryRouter><Account /></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Базовые настройки' })
    expect(screen.queryByText('Не удалось загрузить заявки')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Заявки' }))
    expect(screen.getByText('Не удалось загрузить заявки')).toBeInTheDocument()
  })

  it('каталог показывает пустое состояние', async () => {
    api.mockImplementation((url) => {
      if (String(url).includes('car-attributes')) return Promise.resolve({ rental_classes: [], body_types: [] })
      if (String(url).includes('/cars')) return Promise.resolve({ items: [] })
      return Promise.resolve(null)
    })
    render(<MemoryRouter><Home /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Машин не найдено' })).toBeInTheDocument()
  })
})