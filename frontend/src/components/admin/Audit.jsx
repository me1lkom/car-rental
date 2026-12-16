import { useState } from "react"
import { Link } from "react-router-dom"
import { carName, formatDate, formatPrice } from "../../api"
import { statuses, reasons } from "../../reviews"
import { Dates, Dialog, Filters, Id, List, Pagination, Request, Select, Table, carStates, dateTime, roles, states, useData, useList } from "./common"

const entities = { rental: "Аренда", car: "Автомобиль", extra: "Услуга", payment: "Платёж", user: "Пользователь", review: "Отзыв" }
const actors = { user: "Пользователь", service: "Сервис", system: "Система" }
const labels = {
  "rental.created": "Создана аренда", "rental.car_changed": "Заменён автомобиль", "rental.dates_changed": "Перенесены даты",
  "rental.confirmed": "Аренда подтверждена", "rental.rejected": "Аренда отклонена", "rental.activated": "Аренда начата",
  "rental.completed": "Аренда завершена", "rental.cancelled": "Аренда отменена", "rental.payment_started": "Начата оплата",
  "rental.paid": "Аренда оплачена", "payment.created": "Создан платёж", "payment.pending": "Ожидание платежа",
  "payment.succeeded": "Платёж прошёл", "payment.canceled": "Платёж отменён",
  "car.photos_changed": "Изменены фотографии автомобиля",
  "car.created": "Добавлен автомобиль", "car.updated": "Изменены данные авто", "car.price_changed": "Изменён тариф авто",
  "car.status_changed": "Изменён статус авто", "car.deleted": "Автомобиль в архиве", "car.restored": "Автомобиль восстановлен",
  "extra.created": "Добавлена услуга", "extra.updated": "Изменена услуга", "extra.price_changed": "Изменена цена услуги",
  "extra.pricing_changed": "Изменён расчёт услуги", "user.created": "Создан пользователь", "user.registered": "Регистрация",
  "user.updated": "Изменён профиль", "user.contacts_changed": "Изменены контакты", "user.password_changed": "Изменён пароль",
  "user.blocked": "Пользователь заблокирован", "user.unblocked": "Пользователь разблокирован",
  "review.created": "Добавлен отзыв", "review.resubmitted": "Отзыв отправлен повторно", "review.published": "Отзыв опубликован",
  "review.rejected": "Отзыв отклонён", "review.hidden": "Отзыв скрыт", "review.restored": "Отзыв восстановлен",
}
const operations = { add: "Добавление", remove: "Удаление", replace: "Замена", primary: "Выбор обложки", order: "Изменение порядка" }
const names = {
  photo_ids: "Порядок фото", primary_photo_id: "Обложка",
  car_id: "Автомобиль", start_date: "Начало", end_date: "Окончание", status: "Статус", total_price: "Итого", extras: "Услуги",
  price: "Стоимость", price_per_day: "За сутки", pricing_type: "Расчёт", code: "Код", name: "Имя / название", rating: "Оценка",
  license_plate: "Госномер", brand: "Марка", model: "Модель", year: "Год", body_type_id: "Кузов", drive_type_id: "Привод",
  rental_class_id: "Класс", transmission_id: "Коробка", fuel_type_id: "Топливо", seats: "Мест", doors: "Дверей",
  surname: "Фамилия", email: "Почта", phone: "Телефон", description: "Описание", image_url: "Фото",
  blocked: "Блокировка", currency: "Валюта", amount: "Сумма", deleted_at: "В архиве с", blocked_at: "Заблокирован с", rental_id: "Заявка",
}
const paymentStates = { creating: "Создаётся", pending: "Ожидание", succeeded: "Прошёл", canceled: "Отменён" }
const filters = ["actor_id", "actor_type", "actor_role", "entity_type", "entity_id", "action", "request_id", "date_from", "date_to"]

function CarValue({ id, admin }) {
  const car = useData("/cars/" + id + (admin ? "/admin" : ""))
  return <Link className="desk-link" to={"/admin/cars/" + id}>{car.data && carName(car.data)} №{id}</Link>
}

function display(key, value, entity, admin) {
  if (value == null) return "—"
  if (key === "blocked") return value ? "Да" : "Нет"
  if (key === "car_id") return <CarValue id={value} admin={admin} />
  if (key === "status") {
    const options = { car: carStates, rental: states, payment: paymentStates, review: statuses }
    return options[entity]?.[value] || value
  }
  if (key === "pricing_type") return value === "fixed" ? "Разово" : "За сутки"
  if (["price", "total_price", "price_per_day", "amount"].includes(key)) return formatPrice(value)
  if (key.endsWith("_date")) return formatDate(value)
  if (key.endsWith("_at")) return dateTime(value)
  return Array.isArray(value) ? value.join(", ") || "Нет" : String(value)
}

function Diff({ entry, admin }) {
  const keys = Object.keys({ ...entry.old_values, ...entry.new_values })
  const metadata = entry.metadata
  return <>
    {keys.length > 0 && <div className="desk-diff">
      <b>Поле</b><b>Было</b><b>Стало</b>
      {keys.map((key) => (
        <div key={key}>
          <span>{names[key] || key}</span>
          <span>{display(key, entry.old_values?.[key], entry.entity_type || "rental", admin)}</span>
          <span>{display(key, entry.new_values?.[key], entry.entity_type || "rental", admin)}</span>
        </div>
      ))}
    </div>}
    {entry.action === "car.photos_changed" && <p>{operations[metadata?.operation]}{metadata?.photo_id && " · фото №" + metadata.photo_id}</p>}
    {metadata?.changed_fields && <p>Изменены поля · {metadata.changed_fields.map((key) => names[key] || key).join(", ")}</p>}
    {metadata?.demo_override && <p className="desk-warning">Демонстрационное действие</p>}
    {metadata?.reason_code && <p>{reasons[metadata.reason_code]}</p>}
    {entry.reason && <p>Причина · {entry.reason}</p>}
  </>
}

export function RentalHistory({ id, admin }) {
  const [offset, setOffset] = useState(0)
  const source = useData("/rentals/" + id + "/history?limit=8&offset=" + offset)
  return (
    <section className="panel">
      <h2>История аренды</h2>
      <Request source={source}>{({ items, pagination }) => <>
        {!items.length && <p>Записей пока нет.</p>}
        {items.map((event, index) => (
          <article className="desk-event" key={index}>
            <b>{labels[event.action] || event.action}</b>
            <p className="spec">{dateTime(event.created_at)} · {roles[event.actor.role] || actors[event.actor.role]} {event.actor.name}</p>
            <Diff entry={event} admin={admin} />
          </article>
        ))}
        <Pagination page={pagination} onChange={setOffset} />
      </>}</Request>
    </section>
  )
}

function actor(entry) {
  const title = roles[entry.actor_role] || actors[entry.actor_type]
  return title + (entry.actor_id ? " №" + entry.actor_id : "")
}

function target(entry) {
  return entities[entry.entity_type] + " №" + entry.entity_id
}

function AuditDetails({ id, close }) {
  const source = useData("/audit/" + id)
  return <Dialog title={"Событие №" + id} onClose={close}>
    <Request source={source}>{(entry) => {
      const type = entry.entity_type
      const rental = entry.metadata?.rental_id || entry.new_values?.rental_id
      const links = {
        car: "/admin/cars/" + entry.entity_id, user: "/admin/users/" + entry.entity_id,
        rental: "/admin/rentals/" + entry.entity_id, extra: "/admin/extras",
        review: rental && "/admin/reviews?rental_id=" + rental, payment: rental && "/admin/rentals/" + rental,
      }
      return <>
        <h3>{labels[entry.action] || entry.action}</h3>
        <p>{dateTime(entry.created_at)} · {actor(entry)} · {target(entry)}</p>
        <Diff entry={entry} admin />
        <div className="desk-tools">
          {links[type] && <Link className="desk-link" to={links[type]}>{type === "payment" ? "К аренде" : type === "extra" ? "К услугам" : "Открыть объект"}</Link>}
          {entry.actor_id && <Link className="desk-link" to={"/admin/users/" + entry.actor_id}>Исполнитель</Link>}
        </div>
        <details><summary>Техническая информация</summary><pre>{JSON.stringify(entry, null, 2)}</pre></details>
      </>
    }}</Request>
  </Dialog>
}

export function Audit() {
  const list = useList("/audit", filters)
  const f = list.filters
  const [id, setId] = useState(null)
  return <>
    <h1>Журнал действий</h1>
    <p className="spec">Даты и время по Москве</p>
    <Filters list={list}>
      <Dates values={f} />
      <Select label="Объект" name="entity_type" options={entities} value={f.entity_type} />
      <Id label="№ объекта" name="entity_id" values={f} />
      <Select label="Действие" name="action" options={labels} value={f.action} />
      <details open={Boolean(f.actor_id || f.actor_role || f.actor_type || f.request_id)}>
        <summary>Исполнитель и запрос</summary>
        <div className="desk-fields">
          <Id label="№ исполнителя" name="actor_id" values={f} />
          <Select label="Тип" name="actor_type" options={actors} value={f.actor_type} />
          <Select label="Роль" name="actor_role" options={roles} value={f.actor_role} />
          <label>ID запроса<input name="request_id" defaultValue={f.request_id} placeholder="UUID" /></label>
        </div>
      </details>
    </Filters>
    <List list={list}>{(items) => (
      <Table rowKey="log_id" headings={["Дата и время", "Исполнитель", "Действие", "Объект"]} rows={items}
        cells={(entry) => [dateTime(entry.created_at), actor(entry), <button className="desk-link" onClick={() => setId(entry.log_id)}>{labels[entry.action] || entry.action}</button>, target(entry)]} />
    )}</List>
    {id && <AuditDetails id={id} close={() => setId(null)} />}
  </>
}
