import { CarImage } from "./CarImage"
import { Rating } from "../reviews"
import { useFavorites } from "../hooks/useFavorites"
import { Link } from "react-router-dom"
import { carName, formatPrice } from "../api"

export function CarCard({ car, dates }) {
  const { items, pending, toggle, loading } = useFavorites()
  const liked = items.some((item) => item.car_id === car.car_id)

  return (
    <article className="card">
      <div className="photo">
        <CarImage car={car} />
        <button
          type="button"
          className={liked ? "fav on" : "fav"}
          aria-label={liked ? "Убрать из избранного" : "В избранное"}
          aria-pressed={liked}
          disabled={loading || pending.includes(car.car_id)}
          onClick={() => toggle(car)}
        >
          <Heart on={liked} />
        </button>
      </div>
      <div className="card-body">
        <h3>{carName(car)}</h3>
        <Rating car={car} />
        <p className="spec">{car.year} · {car.body_type_name || "кузов"} · {car.seats ? car.seats + " мест" : "места"}</p>
        <div className="card-foot">
          <b>{formatPrice(car.price_per_day)} / сутки</b>
          <Link className="btn" to={"/cars/" + car.car_id} state={dates}>Подробнее</Link>
        </div>
      </div>
    </article>
  )
}

function Heart({ on }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 20s-7-4.4-7-9a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 4.6-7 9-7 9z" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" />
    </svg>
  )
}