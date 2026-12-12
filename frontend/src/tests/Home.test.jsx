import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Home } from '../pages/Home'
import { vi } from 'vitest'

vi.mock('../api', () => ({
  api: vi.fn(),
  readUser: () => null,
  clearUser: vi.fn(),
  canManage: () => false,
  carImage: () => '/photo.jpg',
  carName: (c) => `${c.brand} ${c.model}`,
  formatPrice: (n) => n + ' ₽',
  formatDate: (d) => d,
}))

import { api } from '../api'

const mockCars = [
  { car_id: 1, brand: 'Toyota', model: 'Camry', year: 2023, price_per_day: 5000 },
  { car_id: 2, brand: 'BMW', model: 'X5', year: 2024, price_per_day: 9000 },
]

function mockApi({ cars, fail } = {}) {
  api.mockImplementation((url) => {
    if (String(url).includes('car-attributes')) {
      return Promise.resolve({ rental_classes: [], body_types: [] })
    }
    if (String(url).includes('/cars')) {
      if (fail) return Promise.reject(new Error('network'))
      return Promise.resolve({ items: cars || [] })
    }
    return Promise.resolve(null)
  })
}

describe('Каталог и фильтрация', () => {
  beforeEach(() => {
    api.mockReset()
  })

  it('загружает и показывает машины из каталога', async () => {
    mockApi({ cars: mockCars })
    render(<MemoryRouter><Home /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Toyota Camry' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'BMW X5' })).toBeInTheDocument()
  })

  it('показывает сообщение если машин не найдено', async () => {
    mockApi({ cars: [] })
    render(<MemoryRouter><Home /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Машин не найдено' })).toBeInTheDocument()
  })

  it('показывает ошибку если сервер недоступен', async () => {
    mockApi({ fail: true })
    render(<MemoryRouter><Home /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Ошибка сервера' })).toBeInTheDocument()
    expect(screen.getByText(/Каталог временно недоступен/i)).toBeInTheDocument()
  })
})