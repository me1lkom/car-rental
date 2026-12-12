import { useState } from "react"
import { Link } from "react-router-dom"
import { carImage, carName, formatPrice } from "../api"
import { isFavorite, toggleFavorite } from "../saved"

export function CarCard({ car }) {
  const [liked, setLiked] = useState(() => isFavorite(car.car_id))

  return (
    <article className="card">
      <div className="photo">
        <img src={carImage(car)} alt={carName(car)} />
        <button
          type="button"
          className={liked ? "fav on" : "fav"}
          aria-label={liked ? "Убрать из избранного" : "В избранное"}
          onClick={() => setLiked(toggleFavorite(car))}
        >
          <Heart on={liked} />
        </button>
      </div>
      <div className="card-body">
        <h3>{carName(car)}</h3>
        <p className="spec">{car.year} · {car.body_type_name || "кузов"} · {car.seats ? car.seats + " мест" : "места"}</p>
        <div className="card-foot">
          <b>{formatPrice(car.price_per_day)} / сутки</b>
          <Link className="btn" to={"/cars/" + car.car_id}>Подробнее</Link>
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