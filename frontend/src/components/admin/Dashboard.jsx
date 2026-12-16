import { useState } from "react"
import { Link } from "react-router-dom"
import { carName } from "../../api"
import { Stars } from "../../reviews"
import { Request, useData } from "./common"
import { RentalTable } from "./Rentals"

function Summary() {
  const pending = useData("/rentals?status=pending&limit=5")
  const active = useData("/rentals?status=active&limit=1")
  const reviews = useData("/reviews?status=pending&limit=5")
  return <>
    <div className="desk-stats">
      {[
        [pending, "Заявки на рассмотрении", "/admin/rentals?status=pending"],
        [active, "Активные аренды", "/admin/rentals?status=active"],
        [reviews, "Отзывы на модерации", "/admin/reviews?status=pending"],
      ].map(([source, label, to]) => (
        <div className="panel" key={label}>
          <Request source={source}>{(data) => <Link to={to}><strong>{data.pagination.total}</strong>{label} ↗</Link>}</Request>
        </div>
      ))}
    </div>
    <div className="desk-heading"><h2>Требуют решения</h2><Link className="desk-link" to="/admin/rentals?status=pending">Все заявки →</Link></div>
    <Request source={pending}>{({ items }) => items.length ? <RentalTable rows={items} /> : <p className="panel">Новых заявок нет.</p>}</Request>
    <div className="desk-heading"><h2>Очередь отзывов</h2><Link className="desk-link" to="/admin/reviews?status=pending">К модерации →</Link></div>
    <Request source={reviews}>{({ items }) => items.length ? items.map((item) => (
      <Link key={item.review_id} className="desk-preview panel" to={"/admin/reviews?rental_id=" + item.rental.rental_id}>
        <b>{carName(item.car)} · {item.author.name}</b>
        <Stars value={item.rating} />
        <p>{item.comment}</p>
      </Link>
    )) : <p className="panel">Очередь пуста.</p>}</Request>
  </>
}

export function Dashboard({ user }) {
  const [version, setVersion] = useState(0)
  return <>
    <p className="eyebrow">Рабочий кабинет · {user.name}</p>
    <div className="desk-heading">
      <h1>Сводка</h1>
      <button className="btn btn-ghost" onClick={() => setVersion(version + 1)}>Обновить</button>
    </div>
    <Summary key={version} />
  </>
}
