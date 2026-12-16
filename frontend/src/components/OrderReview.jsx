import { useState } from "react"
import toast from "react-hot-toast"
import { api, carName, formatDate } from "../api"
import { Reason, ReviewList, Stars, reviewError, statuses } from "../reviews"

function ReviewForm({ rentalId, review, onSave, onClose, onConflict }) {
  const [rating, setRating] = useState(review?.rating || 0)
  const [comment, setComment] = useState(review?.comment || "")
  const [sending, setSending] = useState(false)
  const text = comment.trim()
  const length = Array.from(text).length
  const unchanged = review && review.rating === rating && review.comment === text
  const valid = rating && length >= 10 && length <= 1000 && !text.includes("\0") && !unchanged

  async function submit(event) {
    event.preventDefault()
    if (!valid || sending) return
    setSending(true)
    try {
      const result = review
        ? await api("/reviews/" + review.review_id, "PATCH", { version: review.version, rating, comment: text })
        : await api("/reviews", "POST", { rental_id: rentalId, rating, comment: text })
      onSave(result)
      toast.success("Отзыв отправлен на модерацию")
    } catch (error) {
      toast.error(reviewError(error))
      if (error.status === 409) onConflict()
    } finally {
      setSending(false)
    }
  }

  return (
    <form className="review-form" onSubmit={submit}>
      <h3>{review ? "Исправить отзыв" : "Оцените аренду"}</h3>
      <div className="score-pick" role="group" aria-label="Оценка">
        {[1, 2, 3, 4, 5].map((n) => (
          <button type="button" key={n} className={n <= rating ? "on" : ""} aria-label={n + " из 5"}
            aria-pressed={rating === n} onClick={() => setRating(n)}>★</button>
        ))}
      </div>
      <textarea aria-label="Текст отзыва" placeholder="Как прошла аренда?" value={comment}
        onChange={(event) => setComment(event.target.value)} />
      <p className={length > 1000 ? "field-error" : "spec"}>{length} / 1000 · Минимум 10 символов</p>
      <p className="spec">{unchanged ? "Измените оценку или текст отзыва." : "После отправки исправить отзыв можно только при отклонении."}</p>
      <div className="review-tools">
        <button className="btn" disabled={!valid || sending}>{sending ? "Отправляем…" : "Отправить на модерацию"}</button>
        <button type="button" className="btn btn-ghost" disabled={sending} onClick={onClose}>Отмена</button>
      </div>
    </form>
  )
}

export function OrderReview({ order, onSave, onConflict }) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [detail, setDetail] = useState(null)
  const review = detail || order.review
  if (order.status_code !== "completed" || (!order.can_review && !review)) return null

  async function toggle() {
    if (open || !review) {
      setOpen(!open)
      return
    }
    setLoading(true)
    try {
      const data = await api("/reviews/" + review.review_id)
      setDetail(data)
      onSave(data)
      setOpen(true)
    } catch (error) {
      toast.error(reviewError(error))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="order-review">
      <div className="review-tools">
        {review && <><Stars value={review.rating} /><b>{statuses[review.status]}</b></>}
        {(!open || (review && review.status !== "rejected")) && (
          <button type="button" className={review ? "btn btn-ghost" : "btn"} disabled={loading} onClick={toggle}>
            {loading ? "Загрузка…" : open ? "Свернуть" : !review ? "Оставить отзыв" : review.status === "rejected" ? "Посмотреть и исправить" : "Мой отзыв"}
          </button>
        )}
      </div>
      {open && detail && <Reason item={detail} />}
      {open && (review?.status === "rejected" || !review ? (
        <ReviewForm rentalId={order.rental_id} review={detail} onClose={() => setOpen(false)}
          onConflict={() => { setOpen(false); setDetail(null); onConflict() }}
          onSave={(data) => { setDetail(data); setOpen(false); onSave(data) }} />
      ) : <p className="review-text">{detail.comment}</p>)}
    </div>
  )
}

export function MyReviews({ onSave }) {
  const [status, setStatus] = useState("")
  const [editing, setEditing] = useState(null)

  return (
    <>
      <h1>Мои отзывы</h1>
      <p className="spec">Новый отзыв можно оставить в разделе «Заявки» после завершения аренды.</p>
      <div className="review-tools">
        <select aria-label="Статус отзыва" value={status} onChange={(event) => { setStatus(event.target.value); setEditing(null) }}>
          <option value="">Все статусы</option>
          {Object.entries(statuses).map(([key, title]) => <option value={key} key={key}>{title}</option>)}
        </select>
      </div>
      <ReviewList path="/reviews/my" key={status} filters={{ status }} empty="Отзывов пока нет">
        {(item, reload) => (
          <article className="panel review" key={item.review_id}>
            <div className="reviews-head"><b>{carName(item.car)}</b><Stars value={item.rating} /></div>
            <p className="spec">VELA-{item.rental.rental_id} · {formatDate(item.rental.start_date)} — {formatDate(item.rental.end_date)}</p>
            <b>{statuses[item.status]}</b>
            <Reason item={item} />
            {editing === item.review_id && item.can_edit ? (
              <ReviewForm review={item} onClose={() => setEditing(null)} onConflict={reload}
                onSave={(data) => { onSave(data); setEditing(null); reload() }} />
            ) : (
              <>
                <p className="review-text">{item.comment}</p>
                {item.can_edit && <button className="btn btn-ghost" onClick={() => setEditing(item.review_id)}>Исправить отзыв</button>}
              </>
            )}
          </article>
        )}
      </ReviewList>
    </>
  )
}
