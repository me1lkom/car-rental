import { Link, useSearchParams } from "react-router-dom"
import { useState } from "react"
import toast from "react-hot-toast"
import { api, carName, formatDate } from "../../api"
import { Dialog } from "./common"
import { RatingFilter, Reason, ReviewList, Stars, reasons, reviewError, statuses } from "./reviews"

const events = {
  "review.created": "Создан", "review.resubmitted": "Отправлен повторно",
  "review.published": "Опубликован", "review.rejected": "Отклонён",
  "review.hidden": "Скрыт", "review.restored": "Восстановлен",
}

function History({ id }) {
  return (
    <ReviewList path={"/reviews/" + id + "/history"} empty="История пуста">
      {(event, reload, index) => (
        <div className="review-event" key={index}>
          <b>{events[event.action] || event.action}</b>
          <p className="spec">{new Date(event.created_at).toLocaleString("ru-RU")} · {event.actor.name || "Автор"}</p>
          {event.new_values.rating && <p>Оценка {event.old_values.rating && event.old_values.rating + " → "}{event.new_values.rating}</p>}
          {event.comment_changed && <p>Текст изменён</p>}
          <Reason item={event} />
        </div>
      )}
    </ReviewList>
  )
}

function ReviewDecision({ item, user, reload }) {
  const [action, setAction] = useState("")
  const [code, setCode] = useState("")
  const [sending, setSending] = useState(false)
  const [history, setHistory] = useState(false)
  const own = item.author.user_id === user.user_id

  async function decide(operation, reason) {
    if (sending || own) return
    const body = { version: item.version }
    if (operation === "hide" || operation === "reject") {
      if (!code || !reason) return "Заполните причину решения."
      body.reason_code = code
      body.reason = reason.trim()
    }
    setSending(true)
    try {
      const result = await api("/reviews/" + item.review_id + "/" + operation, "PATCH", body)
      toast.success("Отзыв " + statuses[result.status].toLowerCase())
      reload()
    } catch (error) {
      if (action && ![404, 409].includes(error.status)) return reviewError(error)
      toast.error(reviewError(error))
      if (error.status === 409 || error.status === 404) {
        setAction("")
        setCode("")
        reload()
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <article className="panel review">
      <div className="reviews-head">
        <Link className="desk-link" to={"/admin/cars/" + item.car.car_id}>{carName(item.car)} · №{item.car.car_id}</Link>
        <Stars value={item.rating} />
      </div>
      <p className="spec"><Link className="desk-link" to={"/admin/rentals/" + item.rental.rental_id}>VELA-{item.rental.rental_id}</Link> · {formatDate(item.rental.start_date)} — {formatDate(item.rental.end_date)}</p>
      <p>{user.role === "admin" ? <Link className="desk-link" to={"/admin/users/" + item.author.user_id}>{item.author.name}</Link> : item.author.name} · №{item.author.user_id} · {formatDate(item.updated_at)} · {statuses[item.status]}</p>
      <p className="review-text">{item.comment}</p>
      <Reason item={item} />
      {item.moderated_by && <p className="spec">Модератор №{item.moderated_by} · {formatDate(item.moderated_at)}</p>}
      {own && <p className="spec">Свой отзыв модерировать нельзя</p>}
      <div className="review-tools">
        {!own && !action && item.status === "pending" && (
          <>
            <button className="btn" disabled={sending} onClick={() => decide("publish")}>Опубликовать</button>
            <button className="btn btn-ghost" disabled={sending} onClick={() => setAction("reject")}>Отклонить</button>
          </>
        )}
        {!own && !action && item.status === "published" &&
          <button className="btn btn-ghost" onClick={() => setAction("hide")}>Скрыть</button>}
        {!own && item.status === "hidden" && user.role === "admin" &&
          <button className="btn" disabled={sending} onClick={() => decide("restore")}>Восстановить</button>}
        <button className="btn btn-ghost" onClick={() => setHistory(!history)}>{history ? "Свернуть историю" : "История"}</button>
      </div>
      {action && (
        <Dialog title={action === "reject" ? "Отклонить отзыв" : "Скрыть отзыв"} reason="required" danger
          submit={action === "reject" ? "Отклонить" : "Скрыть"} disabled={!code}
          onClose={() => { setAction(""); setCode("") }} onSubmit={(form, reason) => decide(action, reason)}>
          <p>Пояснение увидит автор отзыва.</p>
          <label>Категория
            <select required value={code} onChange={(event) => setCode(event.target.value)}>
              <option value="">Выберите причину</option>
              {Object.entries(reasons).map(([key, title]) => <option value={key} key={key}>{title}</option>)}
            </select>
          </label>
        </Dialog>
      )}
      {history && <History id={item.review_id} />}
    </article>
  )
}

const ids = { car_id: "Автомобиль", rental_id: "Заявка", user_id: "Автор", moderated_by: "Модератор" }

export function ReviewModeration({ user }) {
  const [params, setParams] = useSearchParams()
  const filters = {}
  for (const key of Object.keys(ids)) {
    if (params.get(key)) filters[key] = params.get(key)
  }
  const status = params.get("status") ?? (Object.keys(filters).length ? "" : "pending")
  const rating = params.get("rating") || ""
  const [attempt, setAttempt] = useState(0)

  function apply(event) {
    event.preventDefault()
    const next = new URLSearchParams(new FormData(event.currentTarget))
    for (const key of Object.keys(ids)) {
      if (!next.get(key)) next.delete(key)
    }
    next.set("status", status)
    next.set("rating", rating)
    setParams(next)
    setAttempt((n) => n + 1)
  }

  return (
    <section>
      <h1>Отзывы</h1>
      <div className="status-filters">
        {Object.entries({ ...statuses, "": "Все" }).map(([key, title]) => (
          <button className={status === key ? "on" : ""} key={key} onClick={() => setParams({ ...filters, status: key, rating })}>{title}</button>
        ))}
      </div>
      <form className="review-tools" onSubmit={apply} key={JSON.stringify(filters)} onReset={() => setParams({ status })}>
        <RatingFilter value={rating} onChange={(value) => setParams({ ...filters, status, rating: value })} />
        {Object.entries(ids).map(([key, title]) => (
          <input key={key} name={key} defaultValue={filters[key]} type="number" min="1" max="2147483647" aria-label={title} placeholder={title + " №"} />
        ))}
        <button className="btn">Найти</button>
        <button type="reset" className="btn btn-ghost">Сбросить</button>
      </form>
      <ReviewList key={[status, rating, attempt, JSON.stringify(filters)].join("-")} path="/reviews"
        pageOffset={Number(params.get("offset")) || 0}
        onPage={(offset) => setParams({ ...filters, status, rating, offset })}
        filters={{ ...filters, status, rating }} empty="Нет отзывов по этим условиям">
        {(item, reload) => <ReviewDecision key={item.review_id} item={item} user={user} reload={reload} />}
      </ReviewList>
    </section>
  )
}
