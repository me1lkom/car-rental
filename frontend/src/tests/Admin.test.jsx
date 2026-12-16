import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { vi } from "vitest"
import { api } from "../api"
import Admin from "../pages/Admin"
import { rentalActions, shiftEnd } from "../components/admin/Rentals"
import { changes, query } from "../components/admin/common"

vi.mock("../api", async (original) => ({ ...await original(), api: vi.fn() }))

const profile = { user_id: 1, name: "Иван", role: "admin" }
const rental = {
  rental_id: 42, status_code: "pending", start_date: "2027-01-03", end_date: "2027-01-05",
  car: { car_id: 5, brand: "Toyota" }, user: { user_id: 2, name: "Анна" }, total_price: 15000,
}
const empty = { items: [], pagination: { offset: 0, limit: 15, total: 0, has_more: false } }

function open(path, account = profile, values = {}) {
  api.mockImplementation(async (url, method) => {
    if (url === "/auth/me") return account
    if (method) return { ok: true }
    if (url === "/rentals/42") return rental
    if (url.startsWith("/cars/5")) return rental.car
    if (url === "/users/1") return profile
    if (url === "/extras") return []
    return values[url] || empty
  })
  render(<MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/admin/*" element={<Admin />} />
      <Route path="/account" element={<h1>Профиль клиента</h1>} />
    </Routes>
  </MemoryRouter>)
}

// В jsdom нет нативного открытия и закрытия dialog.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})

beforeEach(() => {
  api.mockReset()
  vi.spyOn(window, "scrollTo").mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

test("В деморежиме особые действия доступны только администратору", () => {
  const active = { ...rental, status_code: "active" }
  expect(rentalActions(active, false, "2026-01-01")).toEqual({ actions: [], demo: [], move: false, replace: false })
  expect(rentalActions(active, true, "2026-01-01")).toEqual({ actions: [], demo: ["complete", "cancel"], move: false, replace: true })
  expect(rentalActions(active, false, "2027-01-03").actions).toEqual(["complete"])
})

test.each(["payment_in_progress", "rejected", "cancelled"])("Статус %s допускает только просмотр", (status_code) => {
  expect(rentalActions({ ...rental, status_code }, true, "2027-01-03")).toEqual({ actions: [], demo: [], move: false, replace: false })
})

test("Изменить даты завершённой аренды можно только после проверки отсутствия отзыва", () => {
  const done = { ...rental, status_code: "completed" }
  for (const found of [null, true, false]) {
    expect(rentalActions(done, true, "2027-01-06", found).move).toBe(found === false)
    expect(rentalActions(done, false, "2027-01-06", found).move).toBe(false)
    expect(rentalActions(done, true, "2027-01-06", found).replace).toBe(false)
  }
})

test("Перенос сохраняет длительность, запросы исключают пустые фильтры и неизменённые поля", () => {
  expect(shiftEnd("2028-02-28", 3)).toBe("2028-03-01")
  expect(shiftEnd("2026-12-31", 1)).toBe("2026-12-31")
  expect(changes({ price: 250, name: "Кресло" }, { price: 200, name: "Кресло" })).toEqual({ price: 250 })
  expect(query({ status: "", offset: 0, deleted: false })).toBe("offset=0&deleted=false")
})

test("Менеджер при прямом входе в журнал видит сводку без запроса административных данных", async () => {
  open("/admin/audit", { ...profile, role: "manager" })
  await screen.findByText("Очередь пуста.")
  expect(screen.queryByText("Пользователи")).toBeNull()
  expect(api.mock.calls.some(([path]) => path.startsWith("/audit"))).toBe(false)
})

test("Клиент не получает данные сводки", async () => {
  open("/admin", { ...profile, role: "client" })
  await screen.findByText("Профиль клиента")
  expect(api).toHaveBeenCalledTimes(1)
})

test("Список пользователей читает items и передаёт серверу следующую страницу", async () => {
  open("/admin/users?role=admin", profile, {
    "/users?role=admin&limit=15&offset=0": { items: [profile], pagination: { offset: 0, limit: 15, total: 18, has_more: true } },
  })
  fireEvent.click(await screen.findByText("Далее"))
  await waitFor(() => expect(api).toHaveBeenCalledWith("/users?role=admin&limit=15&offset=15"))
})

test("Нельзя заблокировать свой профиль", async () => {
  open("/admin/users/1")
  await screen.findByText("Изменить профиль")
  expect(screen.queryByText("Заблокировать")).toBeNull()
})

test("Отклонение оплаченной заявки требует причину и предупреждает о возврате", async () => {
  open("/admin/rentals/42")
  fireEvent.click(await screen.findByText("Отклонить"))
  const modal = screen.getByRole("dialog")
  expect(modal).toHaveTextContent("автоматически не вернутся")
  const input = screen.getByLabelText("Причина")
  fireEvent.change(input, { target: { value: "  " } })
  fireEvent.submit(input.form)
  expect(api.mock.calls.some(([, method]) => method === "PATCH")).toBe(false)
  fireEvent.change(input, { target: { value: "  Поломка  " } })
  fireEvent.submit(input.form)
  await waitFor(() => expect(api).toHaveBeenCalledWith("/rentals/42/reject", "PATCH", { reason: "Поломка" }))
})

test("Связанный отзыв открывается по номеру аренды при любом статусе", async () => {
  open("/admin/reviews?rental_id=42")
  await screen.findByText("Нет отзывов по этим условиям")
  expect(api).toHaveBeenCalledWith("/reviews?limit=6&offset=0&rental_id=42")
})
