import { useEffect, useState } from "react"
import { api, formatDate } from "./api"

export const statuses = {
  pending: "На модерации", published: "Опубликован", rejected: "Отклонён", hidden: "Скрыт",
}

export const reasons = {
  insults: "Оскорбления", personal_data: "Персональные данные", spam: "Спам",
  advertising: "Реклама", off_topic: "Не по теме", inappropriate: "Недопустимое содержание",
  moderation_error: "Ошибка модерации",
}

export function reviewError(error) {
  const messages = {
    "Cannot moderate own review": "Свой отзыв модерировать нельзя",
    "Review already exists": "К этой аренде уже есть отзыв",
    "Rental is not completed": "Аренда ещё не завершена",
    "Review status or version conflict": "Отзыв изменился. Проверьте актуальный статус.",
    "Change the rating or comment before resubmitting": "Измените оценку или текст отзыва",
    "Invalid review request": "Проверьте заполненные поля",
  }
  return messages[error.message] || (error.status === 403 ? "Недостаточно прав" : "Не удалось выполнить запрос. Попробуйте ещё раз.")
}

export function Stars({ value }) {
  return <span className="stars" aria-label={"Оценка " + value + " из 5"}>{"★★★★★".slice(0, value)}<span>{"★★★★★".slice(value)}</span></span>
}

export function Rating({ car }) {
  if (!car.reviews_count) return null
  const n = car.reviews_count
  const word = new Intl.PluralRules("ru").select(n)
  return (
    <p className="rating-line">
      <Stars value={Math.round(car.average_rating)} /> {car.average_rating.toFixed(1)} · {n} {word === "one" ? "отзыв" : word === "few" ? "отзыва" : "отзывов"}
    </p>
  )
}

export function Reason({ item }) {
  if (!item.reason) return null
  return <p className="review-text"><b>{reasons[item.reason_code]}</b> · {item.reason}</p>
}

export function ReviewList({ path, filters = {}, empty, children }) {
  const [offset, setOffset] = useState(0)
  const [page, setPage] = useState(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const query = new URLSearchParams({ limit: 6, offset })
  for (const [key, value] of Object.entries(filters)) {
    if (value) query.set(key, value)
  }
  const url = path + "?" + query

  function reload() {
    setPage(null)
    setAttempt((n) => n + 1)
  }

  useEffect(() => {
    let active = true
    setPage(null)
    setFailed(false)
    api(url).then((data) => {
      if (!active) return
      if (offset && !data.items.length) setOffset(0)
      else setPage(data)
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [url, offset, attempt])

  if (failed) return <p role="alert">Не удалось загрузить данные. <button className="btn btn-ghost" onClick={reload}>Повторить</button></p>
  if (!page) return <p className="spec">Загрузка…</p>
  if (!page.items.length) return <p className="spec">{empty}</p>
  const { limit, total, has_more } = page.pagination

  return (
    <div className="review-list">
      {page.items.map((item, index) => children(item, reload, index))}
      {(offset > 0 || has_more) && (
        <div className="review-tools">
          <button className="btn btn-ghost" disabled={!offset} onClick={() => setOffset(offset - limit)}>Назад</button>
          <span>{offset + 1}–{offset + page.items.length} из {total}</span>
          <button className="btn btn-ghost" disabled={!has_more} onClick={() => setOffset(offset + limit)}>Далее</button>
        </div>
      )}
    </div>
  )
}

export function RatingFilter({ value, onChange }) {
  return (
    <select aria-label="Оценка" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">Все оценки</option>
      {[5, 4, 3, 2, 1].map((n) => <option value={n} key={n}>{n} ★</option>)}
    </select>
  )
}

export function CarReviews({ car }) {
  const [sort, setSort] = useState("newest")
  const [rating, setRating] = useState("")
  return (
    <section className="reviews" id="reviews">
      <div className="reviews-head">
        <h2>Отзывы</h2>
        <Rating car={car} />
      </div>
      <div className="review-tools">
        <RatingFilter value={rating} onChange={setRating} />
        <select aria-label="Сортировка отзывов" value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="newest">Сначала новые</option>
          <option value="oldest">Сначала старые</option>
          <option value="rating_desc">Сначала высокие оценки</option>
          <option value="rating_asc">Сначала низкие оценки</option>
        </select>
      </div>
      <ReviewList key={sort + rating} path={"/cars/" + car.car_id + "/reviews"} filters={{ sort, rating }}
        empty={rating ? "Отзывов с такой оценкой нет" : "Опубликованных отзывов пока нет"}>
        {(item) => (
          <article key={item.review_id} className="panel review">
            <div className="reviews-head"><b>{item.author.name}</b><Stars value={item.rating} /></div>
            <p className="spec">Аренда · {new Date(item.rental.year, item.rental.month - 1).toLocaleDateString("ru-RU", { month: "long", year: "numeric" })} · {item.rental.duration_days} дн.</p>
            <p className="review-text">{item.comment}</p>
            <small className="spec">Опубликовано {formatDate(item.published_at)}</small>
          </article>
        )}
      </ReviewList>
    </section>
  )
}
