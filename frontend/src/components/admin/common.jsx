import { useEffect, useRef, useState } from "react"
import { Link, useLocation, useSearchParams } from "react-router-dom"
import toast from "react-hot-toast"
import { api, carName, translateError } from "../../api"

export const roles = { client: "Клиент", manager: "Менеджер", admin: "Администратор" }
export const carStates = { available: "Доступен", unavailable: "Недоступен", maintenance: "На обслуживании" }
export const states = {
  pending_payment: "Ожидает оплаты", payment_in_progress: "Идёт оплата", pending: "На рассмотрении",
  confirmed: "Подтверждена", active: "Активна", completed: "Завершена", cancelled: "Отменена", rejected: "Отклонена",
}

export function CarPhoto({ car, className }) {
  const [failed, setFailed] = useState("")
  const src = car.image_url
  if (!src || src.includes("example.com") || failed === src) {
    return <span className={"desk-no-photo " + className}>Нет фото</span>
  }
  return <img className={className} src={src} alt={carName(car)} onError={() => setFailed(src)} />
}

export function dateTime(value) {
  return value ? new Date(value).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", dateStyle: "short", timeStyle: "short" }) : "—"
}

export function query(values) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) {
    if (value !== "" && value != null) params.set(key, value)
  }
  return params.toString()
}

export function formValues(form, numbers = []) {
  const data = Object.fromEntries(new FormData(form))
  for (const key of Object.keys(data)) {
    if (key !== "password") data[key] = data[key].trim()
    if (numbers.includes(key)) data[key] = Number(data[key])
  }
  return data
}

export function changes(data, original) {
  return Object.fromEntries(Object.entries(data).filter(([key, value]) => value !== (original[key] ?? "")))
}

export function errorText(error) {
  const messages = {
    "Invalid rental status transition": "Переход недоступен. Проверьте статус, дату и настройки деморежима.",
    "Dates unavailable": "Даты заняты. Выберите другой период или автомобиль.",
    "Matching successful payment required": "Оплата не подтверждена или сумма не совпадает.",
    "Replacement car must have the same daily rate": "Выберите автомобиль с тем же тарифом.",
    "Rental cannot be edited": "Изменение аренды недоступно. Проверьте даты, статус и наличие отзыва.",
    "Rental duration cannot be changed": "Нельзя менять продолжительность аренды.",
    "Cannot block the last active administrator": "Нельзя заблокировать последнего активного администратора.",
    "Email already registered": "Эта почта уже занята.",
    "Phone already registered": "Этот телефон уже занят.",
  }
  const translated = translateError(error.message)
  return messages[error.message] || (translated !== error.message && translated) || ({
    400: "Проверьте введённые данные.", 401: "Сессия истекла. Войдите снова.", 403: "Недостаточно прав.",
    413: "Слишком большой объём загрузки. Выберите меньше файлов.",
    404: "Запись не найдена или недоступна.", 409: "Данные изменились или уже существуют. Проверьте запись.",
  })[error.status] || "Не удалось выполнить запрос. Попробуйте ещё раз."
}

export function useData(path) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState({})
  useEffect(() => {
    if (!path) return
    let active = true
    api(path).then((data) => {
      if (active) setResult({ path, data, attempt })
    }).catch((error) => {
      if (active) setResult({ path, error, attempt })
    })
    return () => { active = false }
  }, [path, attempt])
  const ready = path && result.path === path && attempt === result.attempt
  function update(fields) {
    setResult((current) => current.path === path && current.attempt === attempt
      ? { ...current, data: { ...current.data, ...fields } } : current)
  }
  return { update, data: ready ? result.data : null, error: ready ? result.error : null, reload: () => setAttempt((n) => n + 1) }
}

export function Request({ source, children }) {
  if (source.error) return <p role="alert">{errorText(source.error)} <button type="button" className="btn btn-ghost" onClick={source.reload}>Повторить</button></p>
  if (!source.data) return <p className="spec" role="status">Загрузка…</p>
  return children(source.data)
}

export function Pagination({ page, onChange }) {
  const { offset, limit, total, has_more } = page
  if (!offset && !has_more) return null
  return (
    <div className="desk-tools">
      <button type="button" className="btn btn-ghost" disabled={!offset} onClick={() => onChange(Math.max(0, offset - limit))}>Назад</button>
      <span>{offset >= total ? "Всего " + total : (offset + 1) + "–" + Math.min(total, offset + limit) + " из " + total}</span>
      <button type="button" className="btn btn-ghost" disabled={!has_more} onClick={() => onChange(offset + limit)}>Далее</button>
    </div>
  )
}

export function useList(path, fields, defaults = {}) {
  const [params, setParams] = useSearchParams()
  const filters = { ...defaults }
  for (const key of fields) {
    if (params.has(key)) filters[key] = params.get(key)
  }
  const offset = Number(params.get("offset")) || 0
  const source = useData(path + "?" + query({ ...filters, limit: 15, offset }))
  function apply(values) {
    setParams(query(values))
  }
  return { filters, source, apply, move: (offset) => apply({ ...filters, offset }) }
}

export function List({ list, children }) {
  return (
    <Request source={list.source}>
      {({ items, pagination }) => (
        <>
          <div className="desk-tools">
            <b>Найдено · {pagination.total}</b>
            <button type="button" className="desk-link" onClick={list.source.reload}>Обновить</button>
          </div>
          {items.length ? children(items) : <p className="panel">Записей по этим условиям нет.</p>}
          <Pagination page={pagination} onChange={list.move} />
        </>
      )}
    </Request>
  )
}

export function Filters({ list, children, onRead = formValues }) {
  function submit(event) {
    event.preventDefault()
    const values = onRead(event.currentTarget)
    if (!values) return
    if (values.date_from && values.date_to && values.date_from > values.date_to) {
      toast.error("Конечная дата раньше начальной")
      return
    }
    list.apply(values)
  }
  return (
    <form className="desk-filters" key={query(list.filters)} onSubmit={submit}>
      {children}
      <button className="btn">Найти</button>
      <button type="button" className="btn btn-ghost" onClick={(event) => { event.currentTarget.form.reset(); list.apply({}) }}>Сбросить</button>
    </form>
  )
}

export function Select({ label, name, options, value, empty = "Все", required = false }) {
  return (
    <label>{label}
      <select name={name} defaultValue={value ?? ""} required={required}>
        {empty && <option value="">{empty}</option>}
        {Object.entries(options).map(([id, title]) => <option key={id} value={id}>{title}</option>)}
      </select>
    </label>
  )
}

export function Id({ label, name, values }) {
  return <label>{label}<input type="number" min="1" max="2147483647" name={name} defaultValue={values[name]} /></label>
}

export function Dates({ values }) {
  return <>
    <label>С<input type="date" name="date_from" defaultValue={values.date_from} /></label>
    <label>По<input type="date" name="date_to" defaultValue={values.date_to} /></label>
  </>
}

export function BackLink({ path, children }) {
  const { state } = useLocation()
  return <Link className="desk-back" to={path + (state?.listPath === path ? state.search : "")}>{children}</Link>
}

export function Table({ headings, rows, rowKey, cells, to }) {
  const { pathname, search } = useLocation()
  return (
    <div className="desk-table">
      <table>
        <thead><tr>{headings.map((title) => <th key={title}>{title}</th>)}</tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row[rowKey]}>
              {cells(row).map((value, i) => (
                <td key={headings[i]} data-title={headings[i]}>
                  {to ? <Link to={to(row)} state={{ listPath: pathname, search }}>{value}</Link> : <div>{value}</div>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Dialog({ title, children, onClose, onSubmit, submit = "Сохранить", disabled, reason, danger }) {
  const ref = useRef(null)
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    const node = ref.current
    node.showModal()
    return () => node.close()
  }, [])

  async function save(event) {
    event.preventDefault()
    if (!onSubmit || busy || disabled) return
    const form = event.currentTarget
    const value = note.trim()
    if (reason === "required" && !value) return setError("Укажите причину.")
    setBusy(true)
    setError("")
    try {
      const message = await onSubmit(form, value)
      if (message) setError(message)
      else onClose()
    } catch (error) {
      setError(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog className="desk-dialog" aria-label={title} ref={ref} onCancel={(event) => { event.preventDefault(); if (!busy) onClose() }}>
      <form onSubmit={save}>
        <div className="desk-heading">
          <h2>{title}</h2>
          <button type="button" className="desk-close" disabled={busy} aria-label="Закрыть" onClick={onClose}>×</button>
        </div>
        {children}
        {reason && <label>Причина{reason === "optional" && " (необязательно)"}
          <textarea maxLength={500} required={reason === "required"} value={note} onChange={(event) => setNote(event.target.value)} />
          <small>{note.length} / 500</small>
        </label>}
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="desk-tools">
          {onSubmit && <button className={danger ? "btn desk-danger" : "btn"} disabled={disabled || busy || (reason === "required" && !note.trim())}>{busy ? "Сохраняем…" : submit}</button>}
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>{onSubmit ? "Отмена" : "Закрыть"}</button>
        </div>
      </form>
    </dialog>
  )
}
