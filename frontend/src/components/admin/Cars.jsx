import { useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import DatePicker from "react-datepicker"
import { ru } from "date-fns/locale"
import "react-datepicker/dist/react-datepicker.css"
import toast from "react-hot-toast"
import { api, carName, formatDate, formatPrice } from "../../api"
import { CarPhotos, PhotoPicker, photoForm } from "./CarPhotos"
import { Rating } from "./reviews"
import { BackLink, CarPhoto, Dates, Dialog, Filters, Id, List, Pagination, Request, Select, Table, carStates, changes, formValues, states, useData, useList } from "./common"

const attributes = [
  ["body_types", "body_type_id", "Кузов"], ["drive_types", "drive_type_id", "Привод"],
  ["rental_classes", "rental_class_id", "Класс"], ["transmissions", "transmission_id", "Коробка"],
  ["fuel_types", "fuel_type_id", "Топливо"],
]
const numbers = ["year", "price_per_day", "seats", "doors", ...attributes.map(([, id]) => id)]
const fields = ["search", "car_id", "status", "brand", "model", "date_from", "date_to", ...numbers.filter((key) => key !== "price_per_day")]

function Characteristics({ attrs, values, edit }) {
  return <>
    <label>Марка<input name="brand" required={edit} maxLength={50} defaultValue={values.brand} /></label>
    <label>Модель<input name="model" required={edit} maxLength={50} defaultValue={values.model} /></label>
    <label>Год<input name="year" type="number" min="1" max="9999" required={edit} defaultValue={values.year} /></label>
    {attributes.map(([key, id, label]) => (
      <Select key={id} label={label} name={id} options={Object.fromEntries(attrs[key].map((item) => [item[id], item.name]))}
        required={edit} empty={edit ? "Выберите" : "Все"} value={values[id]} />
    ))}
    <label>Мест<input name="seats" type="number" min="2" max="9" required={edit} defaultValue={values.seats} /></label>
    <label>Дверей<input name="doors" type="number" min="2" max="6" required={edit} defaultValue={values.doors} /></label>
  </>
}

function CarForm({ car, attrs, close, reload }) {
  const navigate = useNavigate()
  const [files, setFiles] = useState([])
  const [price, setPrice] = useState(car?.price_per_day)
  const values = car || { year: new Date().getFullYear(), seats: 5, doors: 4, status: "available" }
  async function save(form, reason) {
    const data = formValues(form, numbers)
    delete data.confirmPrice
    if (!data.brand || !data.model || !data.license_plate) return "Заполните марку, модель и госномер."
    const body = car ? changes(data, car) : data
    if (!Object.keys(body).length) return "Нет изменений."
    if (car) {
      if (body.price_per_day && !form.elements.confirmPrice.checked) return "Подтвердите новый тариф."
      if (reason) body.reason = reason
      await api("/cars/" + car.car_id, "PATCH", body)
      reload()
    } else {
      const created = await api("/cars", "POST", files.length ? photoForm(files, data) : data)
      navigate("/admin/cars/" + created.car_id)
    }
    toast.success("Автомобиль сохранён")
  }
  return (
    <Dialog title={car ? "Изменить автомобиль" : "Новый автомобиль"} onClose={close} onSubmit={save} reason={car && "optional"} disabled={!attrs.data}>
      <Request source={attrs}>{(data) => (
        <>
          <div className="desk-fields">
            <label>Госномер<input name="license_plate" required maxLength={20} defaultValue={values.license_plate} /></label>
            <label>₽ за сутки<input name="price_per_day" type="number" min="1" max="2147483647" required defaultValue={values.price_per_day} onChange={(event) => setPrice(Number(event.target.value))} /></label>
            <Select name="status" label="Статус" options={carStates} value={values.status} empty="" required />
            <Characteristics attrs={data} values={values} edit />
          </div>
          {car && price !== car.price_per_day && (
            <label key={price} className="desk-check desk-warning">
              <input type="checkbox" name="confirmPrice" required />
              Изменить тариф с {formatPrice(car.price_per_day)} на {formatPrice(price)} за сутки для новых аренд
            </label>
          )}
          {!car && <PhotoPicker files={files} onChange={setFiles} />}
          {!car?.photos?.length && <label>Резервная ссылка на фото<input name="image_url" placeholder="https://… или /photos/…" maxLength={255} defaultValue={values.image_url || ""} /></label>}
          <label>Описание<textarea name="description" maxLength={500} defaultValue={values.description || ""} /></label>
        </>
      )}</Request>
    </Dialog>
  )
}

export function Cars({ admin }) {
  const list = useList(admin ? "/cars/admin" : "/cars", admin ? [...fields, "deleted"] : fields, admin ? { deleted: "false" } : {})
  const f = list.filters
  const attrs = useData("/cars/car-attributes")
  const [creating, setCreating] = useState(false)
  const archive = f.deleted === "true"
  return <>
    <div className="desk-heading">
      <h1>Автопарк</h1>
      <button className="btn" onClick={() => setCreating(true)}>+ Добавить автомобиль</button>
    </div>
    <div className="status-filters">
      {Object.entries({ "": "Все", ...carStates, ...(admin ? { archive: "Архив" } : {}) }).map(([code, title]) => (
        <button key={code} className={(archive ? "archive" : f.status || "") === code ? "on" : ""}
          onClick={() => list.apply({ ...f, ...(code && code !== "available" ? { date_from: "", date_to: "" } : {}), status: code === "archive" ? "" : code, deleted: admin ? String(code === "archive") : null })}>{title}</button>
      ))}
    </div>
    <Filters list={list} onRead={(form) => {
      const data = formValues(form, [])
      if (!!data.date_from !== !!data.date_to) {
        toast.error("Укажите обе даты для поиска доступных машин")
        return null
      }
      if (data.date_from && data.status && data.status !== "available") {
        toast.error("Для поиска по датам выберите доступные автомобили.")
        return null
      }
      return data
    }}>
      {admin && <input type="hidden" name="deleted" value={f.deleted} />}
      <label className="desk-search">Поиск<input name="search" defaultValue={f.search} maxLength={100} placeholder="Модель, марка или госномер" /></label>
      <Select label="Статус" name="status" options={carStates} value={f.status} />
      <details open={Boolean(f.date_from || f.car_id || f.brand || f.model || numbers.some((key) => f[key]))}>
        <summary>Характеристики и доступность</summary>
        <div className="desk-fields">
          <Id name="car_id" label="№ автомобиля" values={f} />
          <Request source={attrs}>{(data) => <Characteristics attrs={data} values={f} />}</Request>
        </div>
        {!archive && <><p className="spec">Доступность на период · только доступные для аренды машины</p><div className="desk-fields"><Dates values={f} /></div></>}
      </details>
    </Filters>
    <List list={list}>{(items) => (
      <Table rowKey="car_id" headings={["Автомобиль", "Госномер", "Класс", "За сутки", "Статус"]} rows={items}
        to={(car) => "/admin/cars/" + car.car_id}
        cells={(car) => [
          <span className="desk-thumb"><CarPhoto car={car} className="desk-small" /><b>{carName(car)}<small>№{car.car_id} · {car.year}</small></b></span>,
          car.license_plate, car.rental_class_name, formatPrice(car.price_per_day),
          <span className={"desk-badge " + (car.deleted_at ? "" : car.status)}>{car.deleted_at ? "В архиве" : carStates[car.status] || car.status}</span>,
        ]} />
    )}</List>
    {creating && <CarForm attrs={attrs} close={() => setCreating(false)} />}
  </>
}

const openStatuses = "pending_payment,payment_in_progress,pending,confirmed,active"

function Archive({ car, close, reload }) {
  const [offset, setOffset] = useState(0)
  const [confirmed, setConfirmed] = useState(false)
  const path = "/rentals?car_id=" + car.car_id + "&status=" + openStatuses
  const orders = useData(car.deleted_at ? null : path + "&limit=6&offset=" + offset)
  const count = orders.data?.pagination.total
  const disabled = !car.deleted_at && (!orders.data || (count > 0 && !confirmed))
  async function save(form, reason) {
    if (car.deleted_at) {
      await api("/cars/" + car.car_id + "/restore", "PATCH")
    } else {
      const current = await api(path + "&limit=6&offset=" + offset)
      if (current.pagination.total !== count || current.items.some((r, i) => r.rental_id !== orders.data.items[i]?.rental_id)) {
        orders.reload()
        setConfirmed(false)
        return "Список аренд изменился. Проверьте его ещё раз."
      }
      await api("/cars/" + car.car_id, "DELETE", { reason })
    }
    toast.success(car.deleted_at ? "Автомобиль восстановлен" : "Автомобиль в архиве")
    reload()
  }
  return (
    <Dialog title={carName(car) + " · " + car.license_plate} onClose={close} onSubmit={save} disabled={disabled}
      submit={car.deleted_at ? "Восстановить" : "Переместить в архив"} reason={!car.deleted_at && "required"} danger={!car.deleted_at}>
      {car.deleted_at ? <p>Автомобиль вернётся в каталог. Отметки в избранном не восстановятся.</p> : <>
        <p>Автомобиль исчезнет из каталога и избранного пользователей. Аренды сохранятся.</p>
        <Request source={orders}>{({ items, pagination }) => count > 0 ? <>
          <p className="desk-warning">Незавершённых заявок · {count}. Согласуйте замену до архивирования.</p>
          {items.map((r) => <p key={r.rental_id}>
            <Link className="desk-link" to={"/admin/rentals/" + r.rental_id}>VELA-{r.rental_id}</Link>
            {" · "}{states[r.status_code]} · {formatDate(r.start_date)} — {formatDate(r.end_date)}
          </p>)}
          <Pagination page={pagination} onChange={(next) => { setOffset(next); setConfirmed(false) }} />
          <label className="desk-check"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />Подтверждаю архивирование при наличии заявок</label>
        </> : <p>Незавершённых заявок нет.</p>}</Request>
      </>}
    </Dialog>
  )
}

function Calendar({ id }) {
  const periods = useData("/cars/" + id + "/availability")
  return (
    <section className="panel">
      <h2>Календарь недоступности</h2>
      <Request source={periods}>{({ unavailable_periods }) => (
        <div className="desk-pair">
          <DatePicker inline locale={ru} excludeDateIntervals={unavailable_periods.map((p) => ({
            start: new Date(p.start_date + "T00:00:00"), end: new Date(p.end_date + "T00:00:00"),
          }))} />
          <div>
            <p className="spec">Периоды бронирования с учётом подготовки машины. Статус автопарка учитывается отдельно.</p>
            {!unavailable_periods.length && <p>Нет занятых дат.</p>}
            {unavailable_periods.map((p, i) => <p key={i}>{formatDate(p.start_date)} — {formatDate(p.end_date)}</p>)}
          </div>
        </div>
      )}</Request>
    </section>
  )
}

export function CarDetails({ admin }) {
  const { id } = useParams()
  const source = useData("/cars/" + id + (admin ? "/admin" : ""))
  const [modal, setModal] = useState("")
  const attrs = useData(modal === "edit" ? "/cars/car-attributes" : null)
  const close = () => setModal("")
  return <>
    <BackLink path="/admin/cars">← Автопарк</BackLink>
    <Request source={source}>{(car) => <>
      <div className="desk-heading">
        <h1>{carName(car)}</h1>
        <span className="desk-badge">{car.deleted_at ? "В архиве" : carStates[car.status] || car.status}</span>
      </div>
      <div className="desk-pair panel">
        <CarPhoto car={car} className="desk-cover" />
        <div>
          <h2>{formatPrice(car.price_per_day)} / сутки</h2>
          <p>№{id} · {car.license_plate} · {car.year}</p>
          <p>{[car.body_type_name, car.rental_class_name, car.drive_type_name, car.transmission_name, car.fuel_type_name].filter(Boolean).join(" · ")}</p>
          <p>Мест · {car.seats} · Дверей · {car.doors}</p>
          <p>{car.description}</p>
          {car.reviews_count ? <Rating car={car} /> : <p className="spec">Отзывов пока нет</p>}
        </div>
      </div>
      <div className="desk-tools">
        {!car.deleted_at && <button className="btn" onClick={() => setModal("edit")}>Изменить автомобиль</button>}
        {admin && <button className="btn btn-ghost" onClick={() => setModal("archive")}>{car.deleted_at ? "Восстановить" : "В архив"}</button>}
        <Link className="desk-link" to={"/admin/rentals?car_id=" + id}>Аренды</Link>
        <Link className="desk-link" to={"/admin/reviews?car_id=" + id}>Отзывы</Link>
        {admin && <Link className="desk-link" to={"/admin/audit?entity_type=car&entity_id=" + id}>Журнал действий</Link>}
      </div>
      <CarPhotos car={car} update={source.update} reload={source.reload} />
      {!car.deleted_at && <Calendar id={id} />}
      {modal === "edit" && <CarForm car={car} attrs={attrs} close={close} reload={source.reload} />}
      {modal === "archive" && <Archive car={car} close={close} reload={source.reload} />}
    </>}</Request>
  </>
}
