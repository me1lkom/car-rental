import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Account } from '../pages/Account'
import { vi } from 'vitest'

vi.mock('../api', () => ({
  api: vi.fn(),
  readUser: () => null,
  saveUser: vi.fn(),
  clearUser: vi.fn(),
  formatDate: (d) => d,
  formatPrice: (n) => n + ' ₽',
  carName: (c) => c?.brand || '',
  carImage: () => '/photo.jpg',
  rentalStatus: (o) => o?.status_code || '',
  translateError: (m) => m,
  canManage: () => false,
}))

import { api } from '../api'

const user = { name: 'Иван', surname: 'Иванов', email: 'ivan@test.com', role: 'client', phone: '+7999' }

function mockAccount({ orders, ordersFail } = {}) {
  api.mockImplementation((url) => {
    if (String(url).includes('/auth/me')) return Promise.resolve(user)
    if (String(url).includes('/rentals/my')) {
      if (ordersFail) return Promise.reject(new Error('network'))
      return Promise.resolve(orders || [])
    }
    return Promise.resolve(null)
  })
}

describe('Личный кабинет', () => {
  beforeEach(() => api.mockReset())

  it('показывает данные профиля', async () => {
    mockAccount()
    render(<MemoryRouter><Account /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Базовые настройки' })).toBeInTheDocument()
    expect(screen.getAllByText('Иван').length).toBeGreaterThan(0)
    expect(screen.getByText('ivan@test.com')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Проверка документов' })).not.toBeInTheDocument()
  })

  it('показывает сообщение если заявок нет', async () => {
    mockAccount({ orders: [] })
    render(<MemoryRouter><Account /></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Базовые настройки' })
    fireEvent.click(screen.getByRole('button', { name: 'Заявки' }))
    expect(screen.getByRole('heading', { name: 'Пока у вас нет заявок' })).toBeInTheDocument()
  })

  it('показывает ошибку если заявки не загрузились', async () => {
    mockAccount({ ordersFail: true })
    render(<MemoryRouter><Account /></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Базовые настройки' })
    fireEvent.click(screen.getByRole('button', { name: 'Заявки' }))
    expect(screen.getByText('Не удалось загрузить заявки')).toBeInTheDocument()
  })
})