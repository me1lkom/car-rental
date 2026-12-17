import { useState } from "react"
import { Link, useParams } from "react-router-dom"
import toast from "react-hot-toast"
import { api, carName, daysBetween, formatDate, formatPrice, rentalStatus } from "../../api"
import { office, osmMap } from "../../places"
import { BackLink, CarPhoto, Dates, Dialog, Filters, Id, List, Pagination, Request, Table, dateTime, formValues, query, states, useData, useList } from "./common"
import { RentalHistory } from "./Audit"

const fields = ["search", "rental_id", "car_id", "user_id", "status", "date_from", "date_to"]
const actions = { confirm: "Подтвердить", reject: "Отклонить", cancel: "Отменить", activate: "Начать", complete: "Завершить" }

export function RentalTable({ rows }) {
  return (
    <Table headings={["Заявка", "Автомобиль", "Клиент", "Срок", "Итого", "Статус"]} rows={rows}
      rowKey="rental_id" to={(r) => "/admin/rentals/" + r.rental_id}
      cells={(r) => [
        <b>№{r.rental_id}</b>, <>{carName(r.car)}<small>{r.car.license_plate}</small></>,
        r.user.name + " " + r.user.surname, <>{formatDate(r.start_date)}<small>{formatDate(r.end_date)}</small></>,
        formatPrice(r.total_price), <span className={"desk-badge " + r.status_code}>{rentalStatus(r)}</span>,
      ]} />
  )
}

export function Rentals() {
  const list = useList("/rentals", fields)
  const f = list.filters
  const checked = f.status?.split(",") || []
  function read(form) {
    return { ...formValues(form), status: new FormData(form).getAll("status").join(",") }
  }
  return (
    <>
      <h1>Аренды</h1>
      <div className="status-filters">
        {Object.entries({ "": "Все", pending: "Требуют решения", confirmed: "Подтверждённые", active: "Активные", completed: "Завершённые", cancelled: "Отменённые" }).map(([code, title]) => (
          <button key={code} className={(f.status || "") === code ? "on" : ""} onClick={() => list.apply({ ...f, status: code })}>{title}</button>
        ))}
      </div>
      <Filters list={list} onRead={read}>
        <label className="desk-search">Поиск<input name="search" defaultValue={f.search} maxLength={100} placeholder="Автомобиль, госномер или клиент" /></label>
        <Dates values={f} />
        <details open={Boolean(f.rental_id || f.car_id || f.user_id || checked.length > 1)}>
          <summary>Номера и статусы {checked.length ? "· " + checked.map((s) => states[s]).join(", ") : ""}</summary>
          <div className="desk-fields">
            <Id label="№ аренды" name="rental_id" values={f} />
            <Id label="№ авто" name="car_id" values={f} />
            <Id label="№ клиента" name="user_id" values={f} />
          </div>
          <div className="desk-tools">{Object.entries(states).map(([code, title]) => (
            <label className="desk-check" key={code}><input type="checkbox" name="status" value={code} defaultChecked={checked.includes(code)} />{title}</label>
          ))}</div>
        </details>
      </Filters>
      <List list={list}>{(rows) => <RentalTable rows={rows} />}</List>
    </>
  )
}

export function rentalActions(rental, admin, today, hasReview, demoEnabled) {
  const status = rental.status_code
  const early = rental.start_date > today
  const normal = {
    pending_payment: ["cancel"], pending: ["confirm", "reject", "cancel"],
    confirmed: [...(early ? [] : ["activate"]), "reject", "cancel"],
    active: early ? [] : ["complete"],
  }
  const demo = []
  if (demoEnabled && admin && early && status === "confirmed") demo.push("activate")
  if (demoEnabled && admin && early && status === "active") demo.push("complete")
  if (demoEnabled && admin && status === "active") demo.push("cancel")
  const before = ["pending", "confirmed"].includes(status) && (admin || rental.end_date >= today)
  return {
    actions: normal[status] || [], demo,
    move: before || (admin && status === "completed" && hasReview === false),
    replace: before || (admin && status === "active"),
  }
}

export function shiftEnd(start, days) {
  if (!start) return ""
  const date = new Date(start + "T00:00:00Z")
  date.setUTCDate(date.getUTCDate() + days - 1)
  return date.toISOString().slice(0, 10)
}

function Replacement({ rental, admin, original, selected, onSelect }) {
  const [offset, setOffset] = useState(0)
  const [search, setSearch] = useState("")
  const source = useData("/cars?" + query({ date_from: rental.start_date, date_to: rental.end_date, limit: 10, offset, search: search.trim() }))
  return (
    <>
      <label>Доступные автомобили<input type="search" placeholder="Марка, модель, госномер" maxLength={100}
        value={search} onChange={(event) => { setSearch(event.target.value); setOffset(0); onSelect(null) }} /></label>
      {!admin && <p className="spec">Доступна замена только с тарифом {formatPrice(original?.price_per_day)} в сутки.</p>}
      <Request source={source}>{({ items, pagination }) => (
        <>
          {!items.length && <p>Подходящих автомобилей нет.</p>}
          {items.map((car) => (
            <label className="desk-check" key={car.car_id}>
              <input type="radio" name="car" checked={selected?.car_id === car.car_id} onChange={() => onSelect(car)}
                disabled={car.car_id === rental.car.car_id || (!admin && original?.price_per_day !== car.price_per_day)} />
              {carName(car)} · {car.license_plate} · {formatPrice(car.price_per_day)}/сутки
            </label>
          ))}
          <Pagination page={pagination} onChange={(next) => { setOffset(next); onSelect(null) }} />
        </>
      )}</Request>
      {selected && selected.price_per_day !== original?.price_per_day &&
        <p className="desk-warning">Тариф отличается. Убедитесь, что клиент согласен с заменой.</p>}
    </>
  )
}

function RentalDialog({ rental, original, admin, operation, demo, today, reload, onClose }) {
  const [start, setStart] = useState(rental.start_date)
  const [selected, setSelected] = useState(null)
  const days = daysBetween(rental.start_date, rental.end_date)
  const end = shiftEnd(start, days)
  const moving = operation === "move"
  const replacing = operation === "replace"
  const destructive = ["reject", "cancel"].includes(operation)
  const editing = moving || replacing
  const title = moving ? "Перенести даты" : replacing ? "Заменить автомобиль" : actions[operation] + " аренду"
  const invalidDate = !start || start === rental.start_date || (!admin && end < today) || (rental.status_code === "completed" && end > today)

  async function submit(form, reason) {
    const path = editing ? (admin ? "admin" : "manager") : operation
    const body = reason ? { reason } : undefined
    if (moving) Object.assign(body, { start_date: start, end_date: end })
    if (replacing) body.car_id = selected.car_id
    await api("/rentals/" + rental.rental_id + "/" + path, "PATCH", body)
    toast.success("Аренда обновлена")
    reload()
  }

  return (
    <Dialog title={title} onClose={onClose} onSubmit={submit} submit={editing ? "Сохранить" : actions[operation]}
      disabled={(moving && invalidDate) || (replacing && (!selected || (!admin && !original)))}
      danger={destructive} reason={editing || destructive ? "required" : null}>
      <p>VELA-{rental.rental_id} · {carName(rental.car)} · {formatDate(rental.start_date)} — {formatDate(rental.end_date)}</p>
      {demo && <p className="desk-warning">Действие в деморежиме изменит статус аренды и попадёт в журнал.</p>}
      {destructive && rental.status_code !== "pending_payment" && <p className="desk-warning">Деньги клиенту автоматически не вернутся. Согласуйте возврат отдельно.</p>}
      {moving && <>
        <label>Новое начало<input type="date" required value={start} onChange={(event) => setStart(event.target.value)} /></label>
        <p>Окончание · {formatDate(end)} · {days} сут.</p>
        {!admin && end < today && <p className="field-error">Дата окончания уже прошла.</p>}
        {rental.status_code === "completed" && end > today && <p className="field-error">Завершённую аренду нельзя перенести в будущее.</p>}
      </>}
      {replacing && <Replacement rental={rental} admin={admin} original={original} selected={selected} onSelect={setSelected} />}
      {editing && <b>Итог останется прежним · {formatPrice(rental.total_price)}</b>}
    </Dialog>
  )
}

function Place({ title, address, time }) {
  const [open, setOpen] = useState(false)
  const match = address?.match(/(-?\d+\.\d+),\s*(-?\d+\.\d+)\)?$/)
  const point = !address ? office : match && { lat: match[1], lon: match[2] }
  return (
    <div>
      <h3>{title} {time?.slice(0, 5)}</h3>
      <p>{address || office.address}</p>
      {point ? <>
        <button className="desk-link" onClick={() => setOpen(!open)}>{open ? "Скрыть карту" : "Показать на карте"}</button>
        {open && <iframe title={title} src={osmMap(point)} loading="lazy" />}
      </> : <a className="desk-link" target="_blank" rel="noreferrer" href={"https://www.openstreetmap.org/search?query=" + encodeURIComponent(address)}>Найти на карте</a>}
    </div>
  )
}

function Rental({ rental: r, admin, demoEnabled, reload }) {
  const [operation, setOperation] = useState("")
  const car = useData("/cars/" + r.car.car_id + (admin ? "/admin" : ""))
  const checkReview = admin && r.status_code === "completed"
  const reviews = useData(checkReview ? "/reviews?rental_id=" + r.rental_id + "&limit=1" : null)
  const hasReview = reviews.data ? reviews.data.pagination.total > 0 : null
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" })
  const access = rentalActions(r, admin, today, hasReview, demoEnabled)
  return (
    <>
      <div className="desk-heading">
        <h1>Заявка VELA-{r.rental_id}</h1>
        <span className={"desk-badge " + r.status_code}>{rentalStatus(r)}</span>
      </div>
      <p className="spec">Создана {dateTime(r.created_at)} · Время московское</p>
      <div className="desk-pair">
        <section className="panel">
          <h3>Автомобиль</h3>
          {car.data && <CarPhoto car={car.data} className="desk-photo" />}
          <p>{carName(r.car)} · {r.car.year} · {r.car.license_plate}</p>
          {car.error && car.error.status !== 404 && <button className="desk-link" onClick={car.reload}>Повторить загрузку автомобиля</button>}
          {car.error && !admin && car.error.status === 404 ? <p>Автомобиль в архиве</p> :
            <Link className="desk-link" to={"/admin/cars/" + r.car.car_id}>Открыть автомобиль</Link>}
        </section>
        <section className="panel">
          <h3>Клиент</h3>
          <p>{r.user.name} {r.user.surname}</p>
          <p>{r.user.phone}</p><p>{r.user.email}</p>
          {admin && <Link className="desk-link" to={"/admin/users/" + r.user.user_id}>Открыть профиль</Link>}
        </section>
      </div>
      <section className="panel">
        <h2>{formatDate(r.start_date)} — {formatDate(r.end_date)} · {daysBetween(r.start_date, r.end_date)} сут.</h2>
        <div className="desk-pair">
          <Place title="Получение" address={r.delivery_address} time={r.delivery_time} />
          <Place title="Возврат" address={r.return_address} time={r.return_time} />
        </div>
        <p>Дополнительные услуги · {r.extras?.map((extra) => extra.name).join(", ") || "Нет"}</p>
        <h3>Итого · {formatPrice(r.total_price)}</h3>
        {r.status_code === "pending_payment" && r.hold_expires_at && <p>Резерв до {dateTime(r.hold_expires_at)}</p>}
        {r.status_code === "payment_in_progress" && <p>Пока идёт оплата, изменения недоступны.</p>}
        {checkReview && <Request source={reviews}>{() => hasReview && <p>По аренде есть отзыв. Изменение дат недоступно.</p>}</Request>}
        <div className="desk-tools">
          {access.actions.map((key) => <button key={key} className={["reject", "cancel"].includes(key) ? "btn btn-ghost" : "btn"} onClick={() => setOperation(key)}>{actions[key]}</button>)}
          {access.move && <button className="btn btn-ghost" onClick={() => setOperation("move")}>Перенести даты</button>}
          {access.replace && <button className="btn btn-ghost" disabled={!admin && !car.data} onClick={() => setOperation("replace")}>Заменить автомобиль</button>}
          <button className="desk-link" onClick={reload}>Обновить</button>
        </div>
        {access.demo.length > 0 && <div className="desk-tools desk-warning">Деморежим
          {access.demo.map((key) => <button key={key} className="btn btn-ghost" onClick={() => setOperation(key)}>{actions[key]} · демо</button>)}
        </div>}
      </section>
      <div className="desk-tools">
        <Link className="desk-link" to={"/admin/reviews?rental_id=" + r.rental_id}>Отзывы по заявке</Link>
        {admin && <Link className="desk-link" to={"/admin/audit?entity_type=rental&entity_id=" + r.rental_id}>Журнал действий</Link>}
      </div>
      <RentalHistory id={r.rental_id} admin={admin} />
      {operation && <RentalDialog rental={r} original={car.data} admin={admin} operation={operation} today={today}
        demo={access.demo.includes(operation)} reload={reload} onClose={() => setOperation("")} />}
    </>
  )
}

export function RentalDetails({ admin, demoEnabled }) {
  const { id } = useParams()
  const source = useData("/rentals/" + id)
  return <>
    <BackLink path="/admin/rentals">← Все аренды</BackLink>
    <Request source={source}>{(rental) => <Rental rental={rental} admin={admin} demoEnabled={demoEnabled} reload={source.reload} />}</Request>
  </>
}
