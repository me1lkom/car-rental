import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Login } from '../pages/Login'
import { vi } from 'vitest'

vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('../api', () => ({
  api: vi.fn().mockResolvedValue(null),
  translateError: (m) => m,
  saveUser: vi.fn(),
  readUser: () => null,
  clearUser: vi.fn(),
  canManage: () => false,
}))

import { api } from '../api'

function renderLogin() {
  render(
    <MemoryRouter>
      <Login />
    </MemoryRouter>
  )
}

describe('Авторизация', () => {
  it('показывает форму входа', () => {
    renderLogin()
    expect(screen.getByRole('heading', { name: 'Ваши поездки в одном месте' })).toBeInTheDocument()
    expect(screen.getByLabelText('Почта')).toBeInTheDocument()
    expect(screen.getByLabelText('Пароль')).toBeInTheDocument()
  })

  it('показывает ошибку при неверных данных', async () => {
    api.mockImplementation((url) => {
      if (String(url).includes('/auth/login')) {
        return Promise.reject(new Error('Неверная почта или пароль'))
      }
      return Promise.resolve(null)
    })
    renderLogin()
    fireEvent.change(screen.getByLabelText('Почта'), { target: { value: 'bad@test.com' } })
    fireEvent.change(screen.getByLabelText('Пароль'), { target: { value: 'wrongpass' } })
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }))
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Неверная почта или пароль')
    })
    expect(screen.getByRole('heading', { name: 'Ваши поездки в одном месте' })).toBeInTheDocument()
  })
})