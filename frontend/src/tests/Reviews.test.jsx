import { MemoryRouter } from "react-router-dom"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { vi } from "vitest"
import { api } from "../api"
import { CarReviews } from "../reviews"
import { OrderReview } from "../components/OrderReview"
import { ReviewModeration } from "../components/ReviewModeration"

vi.mock("../api", async (original) => ({ ...await original(), api: vi.fn() }))

const order = { rental_id: 7, status_code: "completed", can_review: true }
const item = {
  review_id: 9, version: 3, rating: 4, comment: "Машина в отличном состоянии", status: "pending",
  rental: { ...order, month: 12, year: 2025, duration_days: 3 },
  car: { car_id: 2, brand: "BMW" }, author: { user_id: 1, name: "Анна" },
}
const page = (entry) => ({ items: [entry], pagination: { offset: 0, limit: 6, total: 1 } })
const button = (name) => screen.getByRole("button", { name })
const click = (name) => fireEvent.click(button(name))
const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

beforeEach(() => api.mockReset())

test("Отзыв только у доступной завершённой заявки, проверяет длину и отправляет ID аренды", async () => {
  const save = vi.fn()
  api.mockResolvedValue(item)
  const { rerender } = render(<OrderReview order={{ ...order, status_code: "active" }} />)
  expect(screen.queryByText("Оставить отзыв")).toBeNull()
  rerender(<OrderReview order={order} onSave={save} />)
  click("Оставить отзыв")
  click("4 из 5")
  change("Текст отзыва", " 123456789 ")
  expect(button("Отправить на модерацию")).toBeDisabled()
  change("Текст отзыва", "а".repeat(1001))
  expect(button("Отправить на модерацию")).toBeDisabled()
  change("Текст отзыва", item.comment)
  click("Отправить на модерацию")
  await screen.findByText("На модерации")
  expect(api).toHaveBeenCalledWith("/reviews", "POST", { rental_id: 7, rating: 4, comment: item.comment })
  expect(screen.queryByText("Оставить отзыв")).toBeNull()
})

test("После отказа видна причина, повторная отправка требует изменений и версии", async () => {
  const review = { ...item, status: "rejected", reason_code: "spam", reason: "Уберите ссылку" }
  api.mockResolvedValueOnce(review).mockResolvedValueOnce(item)
  render(<OrderReview order={{ ...order, review, can_review: false }} onSave={vi.fn()} />)
  click("Посмотреть и исправить")
  await screen.findByText(/Уберите ссылку/)
  expect(button("Отправить на модерацию")).toBeDisabled()
  click("5 из 5")
  click("Отправить на модерацию")
  await screen.findByText("На модерации")
  expect(api).toHaveBeenLastCalledWith("/reviews/9", "PATCH", { version: 3, rating: 5, comment: item.comment })
})

test("Карточка показывает публичный срок аренды без формы, отправляет фильтр оценки", async () => {
  api.mockResolvedValue(page(item))
  render(<CarReviews car={item.car} />)
  await screen.findByText(/декабрь 2025.*3 дн/)
  expect(screen.queryByRole("textbox")).toBeNull()
  change("Оценка", "4")
  await waitFor(() => expect(api).toHaveBeenCalledWith(expect.stringMatching(/^\/cars\/2\/reviews\?.*rating=4/)))
})

test.each([
  ["manager", 2, "hidden", "Восстановить", false],
  ["admin", 2, "hidden", "Восстановить", true],
  ["admin", 1, "pending", "Опубликовать", false],
  ["manager", 2, "published", "Скрыть", true],
])("Права %s №%i при статусе %s", async (role, user_id, status, action, allowed) => {
  api.mockResolvedValue(page({ ...item, status }))
  render(<MemoryRouter><ReviewModeration user={{ role, user_id }} /></MemoryRouter>)
  await screen.findByText(item.comment)
  expect(Boolean(screen.queryByText(action))).toBe(allowed)
})

test("Отказ требует обе причины, конфликт обновляет очередь без повтора действия", async () => {
  api.mockResolvedValueOnce(page(item)).mockRejectedValueOnce({ status: 409 }).mockResolvedValue(page({ ...item, status: "published" }))
  render(<MemoryRouter><ReviewModeration user={{ role: "manager", user_id: 2 }} /></MemoryRouter>)
  await screen.findByText(item.comment)
  click("Отклонить")
  change("Причина", "spam")
  expect(button("Отклонить отзыв")).toBeDisabled()
  change("Пояснение автору", "Уберите ссылку")
  click("Отклонить отзыв")
  await screen.findByText("Скрыть")
  expect(api).toHaveBeenNthCalledWith(2, "/reviews/9/reject", "PATCH", { version: 3, reason_code: "spam", reason: "Уберите ссылку" })
  expect(api).toHaveBeenCalledTimes(3)
})
