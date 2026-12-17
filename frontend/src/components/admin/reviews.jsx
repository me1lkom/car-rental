import { useState } from "react"
import { Pagination, Request, query, useData } from "./common"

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

export function ReviewList({ path, filters = {}, empty, children, pageOffset, onPage }) {
  const [offset, setOffset] = useState(0)
  const source = useData(path + "?" + query({ ...filters, limit: 6, offset: pageOffset ?? offset }))
  return (
    <Request source={source}>{({ items, pagination }) => (
      <div className="review-list">
        {!items.length && <p className="spec">{empty}</p>}
        {items.map((item, index) => children(item, source.reload, index))}
        <Pagination page={pagination} onChange={onPage || setOffset} />
      </div>
    )}</Request>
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
