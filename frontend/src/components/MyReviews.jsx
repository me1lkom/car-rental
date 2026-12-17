import { useState } from "react"
import toast from "react-hot-toast"
import { api, carName, formatDate } from "../api"
import { useList } from "../hooks/useList"
import { ListState } from "./ListState"

export const reviewStatus = {
  pending: "На модерации",
  published: "Опубликован",
  rejected: "Отклонён",
  hidden: "Скрыт",
}

export function MyReviews({ onChange }) {
  const reviews = useList("/reviews/my")
  const [editing, setEditing] = useState(null)

  function update(review) {
    setEditing(null)
    if (reviews.status === "all") reviews.replace("review_id", review)
    else reviews.reload()
    onChange(review)
  }

  return (
    <>
      <p className="account-kicker">Аренда</p>
      <h1>Мои отзывы</h1>
      <div className="status-filters">
        {Object.entries({ all: "Все", ...reviewStatus }).map(([code, label]) => (
          <button key={code} type="button" className={reviews.status === code ? "on" : ""}
            onClick={() => { setEditing(null); reviews.filter(code) }}>{label}</button>
        ))}
      </div>
      {!reviews.loading && !reviews.error && !reviews.items.length && (
        <p className="lead">{reviews.status === "all" ? "Оставить отзыв можно в заявках после завершения аренды." : "Отзывов с таким статусом нет"}</p>
      )}
      <div className="review-list">
        {reviews.items.map((item) => (
          <article className="panel review" key={item.review_id}>
            <div>
              <b>{carName(item.car)}</b>
              <span>{reviewStatus[item.status]}</span>
            </div>
            <p className="spec">Заявка-{item.rental.rental_id} · {formatDate(item.rental.start_date)} — {formatDate(item.rental.end_date)}</p>
            {item.reason && <p className="spec">Причина — {item.reason}</p>}
            {editing === item.review_id ? (
              <ReviewBox review={item} onSaved={update} onCancel={() => setEditing(null)}
                onConflict={() => { setEditing(null); reviews.reload(); onChange() }} />
            ) : (
              <>
                <b className="stars" aria-label={item.rating + " из 5"}>{"★".repeat(item.rating)}</b>
                <p>{item.comment}</p>
                {item.can_edit && <button className="btn btn-ghost" onClick={() => setEditing(item.review_id)}>Исправить отзыв</button>}
              </>
            )}
          </article>
        ))}
      </div>
      <ListState list={reviews} message="Не удалось загрузить отзывы" />
    </>
  )
}

export function ReviewBox({ rentalId, review, onSaved, onCancel, onConflict }) {
  const [score, setScore] = useState(review?.rating ?? 5)
  const [text, setText] = useState(review?.comment ?? "")
  const [sending, setSending] = useState(false)
  const length = Array.from(text.trim()).length
  const unchanged = review && score === review.rating && text.trim() === review.comment

  async function send(event) {
    event.preventDefault()
    if (sending || unchanged || length < 10 || length > 1000) return
    setSending(true)
    try {
      const body = { rating: score, comment: text.trim() }
      const result = review
        ? await api("/reviews/" + review.review_id, "PATCH", { ...body, version: review.version })
        : await api("/reviews", "POST", { ...body, rental_id: rentalId })
      onSaved(result)
      toast.success("Отзыв отправлен на модерацию")
    } catch (error) {
      if (error.status === 409) {
        toast.error("Состояние отзыва изменилось. Обновляем данные")
        onConflict()
      } else {
        toast.error("Не удалось отправить отзыв. Попробуйте ещё раз")
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <form className="review-form" onSubmit={send}>
      <p className="spec">{review ? "Измените оценку или текст" : "Оставить отзыв"}</p>
      <div className="score-pick">
        {[1, 2, 3, 4, 5].map((value) => (
          <button type="button" key={value} className={value <= score ? "on" : ""} disabled={sending}
            aria-label={value + " из 5"} aria-pressed={value === score} onClick={() => setScore(value)}>★</button>
        ))}
      </div>
      <textarea value={text} disabled={sending} onChange={(event) => setText(event.target.value)} placeholder="Как прошла аренда" />
      <p className={length > 1000 ? "error" : "spec"}>{length} / 1000 · минимум 10 символов</p>
      <button className="btn" type="submit" disabled={sending || unchanged || length < 10 || length > 1000}>
        {sending ? "Отправка…" : review ? "Отправить повторно" : "Отправить"}
      </button>
      {onCancel && <button className="btn btn-ghost" type="button" disabled={sending} onClick={onCancel}>Отмена</button>}
    </form>
  )
}
