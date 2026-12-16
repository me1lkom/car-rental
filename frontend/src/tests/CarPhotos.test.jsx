import { MemoryRouter } from "react-router-dom"
import { Cars } from "../components/admin/Cars"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { vi } from "vitest"
import { api, carImage } from "../api"
import { CarPhotos, PhotoPicker, photoForm } from "../components/admin/CarPhotos"

const photos = [{ id: 8, url: "/a.webp" }, { id: 3, url: "/b.webp", is_primary: true }]
const car = { car_id: 7, photos, image_url: "/b.webp" }
const file = new File(["photo"], "a.png", { type: "image/png" })
const response = (data, status = 200) => new Response(JSON.stringify(data), { status })
const update = vi.fn()
const reload = vi.fn()

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal("fetch", vi.fn(async () => response(car)))
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL() { return "blob:preview" }
    static revokeObjectURL() {}
  })
})
afterEach(() => vi.unstubAllGlobals())

test("Создание с файлами отправляет поля и фото в заданном порядке без ручной установки Content-Type", async () => {
  const other = new File(["b"], "b.jpg", { type: "image/jpeg" })
  const body = photoForm([other, file], { year: 2026, image_url: "" })
  await api("/cars", "POST", body)
  expect(fetch.mock.calls[0][1].headers).toBeUndefined()
  expect(body.get("year")).toBe("2026")
  expect(body.has("image_url")).toBe(false)
  expect(body.getAll("photos")).toEqual([other, file])
})

test("После обновления сессии повторная отправка сохраняет файл и ошибку сервера", async () => {
  fetch.mockResolvedValueOnce(response({}, 401)).mockResolvedValueOnce(response({}))
    .mockResolvedValueOnce(response({ error: "Invalid photo type" }, 415))
  const body = photoForm([file], {}, true)
  await expect(api("/cars/7/photos/8", "PUT", body)).rejects.toMatchObject({ status: 415 })
  expect(fetch.mock.calls[2][1].body.get("photo")).toBe(file)
})

test("Лимит, размер и тип проверяются до загрузки", () => {
  const onChange = vi.fn()
  render(<PhotoPicker files={[]} limit={1} onChange={onChange} />)
  for (const files of [[file, file], [new File(["x"], "x.gif", { type: "image/gif" })], [{ type: "image/png", size: 10485761 }]]) {
    fireEvent.change(screen.getByLabelText("Файлы фотографий"), { target: { files } })
    expect(screen.getByRole("alert")).toBeInTheDocument()
  }
  expect(onChange).not.toHaveBeenCalled()
})

test("Архив только для просмотра, старая ссылка и пустое фото поддерживаются", () => {
  render(<CarPhotos car={{ ...car, deleted_at: "2026-12-01" }} />)
  expect(screen.queryAllByRole("button")).toHaveLength(0)
  expect(screen.getAllByRole("link")).toHaveLength(2)
  expect(carImage({ image_url: "/old.jpg" })).toBe("/old.jpg")
  expect(carImage({})).toBe("/car-placeholder.svg")
})

test.each([
  ["Переместить вправо", "/order", "PATCH", null],
  ["Сделать обложкой", "/8/primary", "PATCH", null],
  ["Удалить фото", "/8", "DELETE", "Удалить"],
  ["Заменить фото", "/8", "PUT", "Заменить"],
  ["Добавить фото", "", "POST", "Загрузить"],
])("%s отправляет запрос и применяет ответ сервера", async (label, suffix, method, submit) => {
  render(<CarPhotos car={car} update={update} reload={reload} />)
  fireEvent.click(screen.getAllByRole("button", { name: label })[0])
  if (["PUT", "POST"].includes(method)) fireEvent.change(screen.getByLabelText("Файлы фотографий"), { target: { files: [file] } })
  if (submit) fireEvent.click(screen.getByRole("button", { name: submit }))
  await waitFor(() => expect(update).toHaveBeenCalledWith(car))
  const [url, options] = fetch.mock.calls[0]
  expect(url).toBe("/api/cars/7/photos" + suffix)
  expect(options.method).toBe(method)
  if (method === "PUT") expect(options.body.get("photo")).toBe(file)
  else if (method === "POST") expect(options.body.getAll("photos")).toEqual([file])
  else if (suffix === "/order") expect(JSON.parse(options.body)).toEqual({ photo_ids: [3, 8] })
  else expect(options.body).toBeUndefined()
})

test("При конфликте порядка перечитываем актуальную карточку", async () => {
  fetch.mockResolvedValueOnce(response({ error: "Photo list changed or incomplete" }, 409))
  render(<CarPhotos car={car} update={update} reload={reload} />)
  fireEvent.click(screen.getAllByLabelText("Переместить вправо")[0])
  await waitFor(() => expect(reload).toHaveBeenCalledOnce())
  expect(update).not.toHaveBeenCalled()
})

test.each([true, false])("Создание автомобиля через форму, есть фотографии — %s", async (withFiles) => {
  const attrs = {}
  for (const key of ["body_type", "drive_type", "rental_class", "transmission", "fuel_type"]) {
    attrs[key + (key === "rental_class" ? "es" : "s")] = [{ [key + "_id"]: 1, name: "Вариант" }]
  }
  fetch.mockImplementation(async (url, options) => {
    if (options.method === "POST") return response(car, 201)
    return response(url.endsWith("car-attributes") ? attrs : { items: [], pagination: { total: 0 } })
  })
  render(<MemoryRouter><Cars admin /></MemoryRouter>)
  fireEvent.click(screen.getByText("+ Добавить автомобиль"))
  const form = (await screen.findByLabelText("Госномер")).form
  for (const [name, value] of Object.entries({ brand: "BMW", model: "X5", license_plate: "А123АА77", price_per_day: "5000" })) {
    fireEvent.change(form.elements[name], { target: { value } })
  }
  for (const select of form.querySelectorAll("select[required]")) {
    if (select.name !== "status") fireEvent.change(select, { target: { value: "1" } })
  }
  if (withFiles) fireEvent.change(screen.getByLabelText("Файлы фотографий"), { target: { files: [file] } })
  fireEvent.click(screen.getByText("Сохранить"))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  const posts = fetch.mock.calls.filter(([, options]) => options.method === "POST")
  expect(posts).toHaveLength(1)
  const [url, { body }] = posts[0]
  expect(url).toBe("/api/cars")
  if (withFiles) {
    expect(body.get("brand")).toBe("BMW")
    expect(body.get("price_per_day")).toBe("5000")
    expect(body.getAll("photos")).toEqual([file])
  } else expect(JSON.parse(body)).toMatchObject({ brand: "BMW", price_per_day: 5000 })
})
