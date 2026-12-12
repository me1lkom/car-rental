import { useEffect, useState } from "react"
import { Link, useParams } from "react-router-dom"
import DatePicker from "react-datepicker"
import { ru } from "date-fns/locale"
import "react-datepicker/dist/react-datepicker.css"
import toast from "react-hot-toast"
import { Header } from "../components/Header"
import { CarCard } from "../components/CarCard"
import { api, carImage, carName, formatDate, formatPrice } from "../api"
import { isFavorite, rememberCar, toggleFavorite } from "../saved"
import { extraSum, extras } from "../extras"
import { addReview, averageRating, getCarReviews } from "../reviews"
import { deliveryPrice, deliveryTimes, findAddress, inMoscow, office, osmMap } from "../Places"

function toISO(date) {
  if (!date) return ""
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return date.getFullYear() + "-" + month + "-" + day
}

export function Car() {
  const { id } = useParams()
  const [car, setCar] = useState(null)
  const [periods, setPeriods] = useState([])
  const [similar, setSimilar] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [startDate, setStartDate] = useState(null)
  const [endDate, setEndDate] = useState(null)
  const [photoIndex, setPhotoIndex] = useState(0)
  const [favorite, setFavorite] = useState(false)
  const [picked, setPicked] = useState([])
  const [reviews, setReviews] = useState([])
  const [score, setScore] = useState(5)
  const [reviewText, setReviewText] = useState("")
  const [delivery, setDelivery] = useState(false)
  const [place, setPlace] = useState("")
  const [drop, setDrop] = useState(null)
  const [addressError, setAddressError] = useState("")
  const [time, setTime] = useState("10:00")

  useEffect(() => {
    setLoading(true)
    setError("")
    api("/cars/" + id)
      .then((data) => {
        setCar(data)
        rememberCar(data)
        setFavorite(isFavorite(data.car_id))
        setReviews(getCarReviews(data.car_id))
        setLoading(false)
        api("/cars").then((list) => {
          const items = list?.items || list || []
          const related = items.filter((item) => String(item.car_id) !== String(data.car_id) && (
            item.body_type_id === data.body_type_id || item.rental_class_id === data.rental_class_id
          ))
          const fallback = items.filter((item) => String(item.car_id) !== String(data.car_id))
          setSimilar((related.length ? related : fallback).slice(0, 3))
        }).catch(() => setSimilar([]))
      })
      .catch((err) => {
        setError(err.status === 404 ? "Машина не найдена" : "Не удалось загрузить машину")
        setLoading(false)
      })
    api("/cars/" + id + "/availability")
      .then((data) => setPeriods(data.unavailable_periods || []))
      .catch(() => setPeriods([]))
  }, [id])

  if (loading) return <><Header /><main className="page"><article className="panel"><p>Загрузка…</p></article></main></>
  if (error || !car) return (
    <>
      <Header />
      <main className="page">
        <article className="panel">
          <h1>{error || "Машина не найдена"}</h1>
          <Link className="btn" to="/">В каталог</Link>
        </article>
      </main>
    </>
  )

  const photos = [carImage(car), "/photos/interior.jpg", "/photos/eclass-2.jpg"]
    .filter((photo, index, list) => photo && list.indexOf(photo) === index)
  const days = startDate && endDate ? Math.max(0, Math.round((endDate - startDate) / 86400000)) : 0
  const start = toISO(startDate)
  const end = toISO(endDate)
  const busy = days > 0 && periods.some((period) => start < period.end_date && end > period.start_date)
  const bring = delivery ? deliveryPrice : 0
  const canBring = !delivery || Boolean(drop)
  const ready = days > 0 && !busy && canBring
  const rent = (car.price_per_day || 0) * Math.max(days, 0)
  const services = extraSum(picked, Math.max(days, 0))
  const blocked = periods.map((period) => ({
    start: new Date(period.start_date + "T00:00:00"),
    end: new Date(period.end_date + "T00:00:00"),
  }))
  const specs = [
    car.body_type_name && ["Кузов", car.body_type_name],
    car.drive_type_name && ["Привод", car.drive_type_name],
    car.rental_class_name && ["Класс", car.rental_class_name],
    car.transmission_name && ["КПП", car.transmission_name],
    car.fuel_type_name && ["Топливо", car.fuel_type_name],
    car.seats && ["Мест", car.seats],
    car.doors && ["Дверей", car.doors],
    car.year && ["Год", car.year],
  ].filter(Boolean)
  const about = [
    car.year && car.year + " год",
    car.body_type_name,
    car.drive_type_name && car.drive_type_name.toLowerCase() + " привод",
    car.transmission_name,
    car.fuel_type_name,
    car.seats && car.seats + " мест",
  ].filter(Boolean).join(", ")
  const user = JSON.parse(localStorage.getItem("vela-user") || "null")
  const rating = averageRating(reviews)
  const mapPoint = delivery && drop ? drop : office

  function toggleExtra(extraId) {
    setPicked((list) => list.includes(extraId) ? list.filter((item) => item !== extraId) : [...list, extraId])
  }

  function changePlace(event) {
    setPlace(event.target.value)
    setDrop(null)
    setAddressError("")
  }

  async function showPlace() {
    const query = place.trim()
    if (query.length < 8 || !/\d/.test(query)) {
      setDrop(null)
      setAddressError("Напишите улицу и номер дома")
      return
    }
    try {
      const found = await findAddress(query + ", Москва")
      if (!inMoscow(found)) {
        setDrop(null)
        setAddressError("Адрес должен быть в Москве")
        return
      }
      setAddressError("")
      setDrop(found)
    } catch {
      setDrop(null)
      setAddressError("Такой адрес не найден")
    }
  }

  function sendReview(event) {
    event.preventDefault()
    if (reviewText.trim().length < 5) {
      toast.error("Напишите пару слов")
      return
    }
    addReview({
      carId: car.car_id,
      name: user?.name || "Гость",
      rating: score,
      text: reviewText.trim(),
      date: new Date().toISOString().slice(0, 10),
    })
    setReviews(getCarReviews(car.car_id))
    setReviewText("")
    toast.success("Отзыв добавлен")
  }

  const query = new URLSearchParams()
  if (ready) {
    query.set("start", start)
    query.set("end", end)
  }
  if (picked.length) query.set("extras", picked.join(","))
  if (delivery && ready) {
    query.set("delivery", "1")
    query.set("place", drop.name)
    query.set("time", time)
  }

  return (
    <>
      <Header />
      <main className="page car-page">
        <p className="eyebrow"><Link to="/">Автопарк</Link> / {carName(car)}</p>
        <section className="car-layout">
          <div>
            <div className="car-gallery">
              <img src={photos[photoIndex] || photos[0]} alt={carName(car)} />
              {photos.length > 1 && (
                <>
                  <button type="button" className="gallery-arrow prev" onClick={() => setPhotoIndex((i) => (i - 1 + photos.length) % photos.length)}>‹</button>
                  <button type="button" className="gallery-arrow next" onClick={() => setPhotoIndex((i) => (i + 1) % photos.length)}>›</button>
                  <div className="gallery-dots">
                    {photos.map((_, index) => (
                      <button type="button" key={index} className={index === photoIndex ? "on" : ""} onClick={() => setPhotoIndex(index)} />
                    ))}
                  </div>
                </>
              )}
            </div>
            <div className="title-row car-title">
              <div>
                <h1>{carName(car)}</h1>
                <p className="spec">{car.year} · {car.license_plate}</p>
                <p className="rating-line"><Stars value={Math.round(rating)} /> {rating.toFixed(1)} · {reviews.length} отзыва</p>
              </div>
              <button type="button" className={favorite ? "fav-inline on" : "fav-inline"} onClick={() => setFavorite(toggleFavorite(car))}>
                {favorite ? "В избранном" : "В избранное"}
              </button>
            </div>
            <p className="lead">{car.description || "Конкретный автомобиль, не класс на выбор."}</p>
            <p className="includes">{about}.</p>

            <div className="car-map">
              <iframe key={mapPoint.lat + "-" + mapPoint.lon} title="Карта выдачи" src={osmMap(mapPoint)} loading="lazy" />
              <p>
                {delivery && drop
                  ? "Привезти к " + time + ": " + drop.name
                  : "Забрать у офиса: " + office.address}
                {" "}
                <Link to="/contacts">Контакты</Link>
              </p>
            </div>
          </div>

          <aside className="book-card">
            <p className="book-price">{formatPrice(car.price_per_day)} <span>/ сутки</span></p>
            <div className="where">
              <button type="button" className={!delivery ? "on" : ""} onClick={() => setDelivery(false)}>Забрать у офиса</button>
              <button type="button" className={delivery ? "on" : ""} onClick={() => setDelivery(true)}>Привезти ко мне</button>
            </div>
            {delivery ? (
              <div className="bring">
                <input className={addressError ? "bad" : ""} value={place} onChange={changePlace} placeholder="Улица и дом, например проспект Вернадского, 78" />
                {addressError && <p className="field-error">{addressError}</p>}
                {drop && <p className="field-ok">Нашли: {drop.name}</p>}
                <select value={time} onChange={(event) => setTime(event.target.value)}>
                  {deliveryTimes.map((item) => <option key={item}>{item}</option>)}
                </select>
                <button type="button" className="btn btn-ghost" onClick={showPlace}>Проверить адрес</button>
              </div>
            ) : (
              <p className="spec">{office.address}. {office.hours}</p>
            )}
            <div className="calendar-wrap">
              <DatePicker
                selected={startDate}
                onChange={(dates) => {
                  const [from, to] = dates || []
                  setStartDate(from || null)
                  setEndDate(to || null)
                }}
                startDate={startDate}
                endDate={endDate}
                selectsRange
                inline
                locale={ru}
                calendarStartDay={1}
                minDate={new Date()}
                excludeDateIntervals={blocked}
              />
            </div>
            {days > 0 && !busy && <p className="book-span">{formatDate(start)} — {formatDate(end)}, {days} дн.</p>}
            {busy && <p className="error">В выбранный срок машина уже занята</p>}

            <div className="book-extras">
              {extras.map((item) => (
                <button type="button" key={item.id} className={picked.includes(item.id) ? "extra on" : "extra"} onClick={() => toggleExtra(item.id)}>
                  <span>
                    <b>{item.name}</b>
                    <small>+{formatPrice(item.price)} / сутки</small>
                  </span>
                  <i />
                </button>
              ))}
            </div>

            <div className="breakdown">
              <div><span>Аренда{ready ? ", " + days + " дн." : ""}</span><span>{ready ? formatPrice(rent) : "—"}</span></div>
              {extras.filter((item) => picked.includes(item.id)).map((item) => (
                <div key={item.id}><span>{item.name}</span><span>{ready ? formatPrice(item.price * days) : "—"}</span></div>
              ))}
              {delivery && <div><span>Доставка к {time}</span><span>{formatPrice(deliveryPrice)}</span></div>}
              <div className="total-line"><span>Итого</span><b>{ready ? formatPrice(rent + services.total + bring) : "—"}</b></div>
            </div>

            <Link
              className="btn full"
              to={"/booking/" + car.car_id + (query.toString() ? "?" + query : "")}
              style={{ pointerEvents: ready ? "auto" : "none", opacity: ready ? 1 : 0.5 }}
            >
              Оформить заявку
            </Link>
          </aside>
        </section>

        <section className="car-details">
          <article className="panel">
            <h2>Характеристики</h2>
            <div className="spec-list">
              {specs.map(([name, value]) => (
                <div key={name} className="spec-row">
                  <span>{name}</span>
                  <b>{value}</b>
                </div>
              ))}
            </div>
          </article>
          <article className="panel">
            <h2>Когда занята</h2>
            {periods.length === 0 && <p className="lead">На ближайшее время свободных ограничений нет. Даты выбираются в календаре.</p>}
            <div className="busy-list">
              {periods.map((period) => (
                <p key={period.start_date + period.end_date}>{formatDate(period.start_date)} — {formatDate(period.end_date)}</p>
              ))}
            </div>
          </article>
        </section>

        <section className="car-flow">
          <h2>Как проходит аренда</h2>
          <div className="flow">
            <article><span>01</span><b>Даты</b><p>Срок выбирается в календаре. Занятый день отметить нельзя.</p></article>
            <article><span>02</span><b>Заявка</b><p>Имя и телефон подставляются из профиля, заново вводить не нужно.</p></article>
            <article><span>03</span><b>Предоплата</b><p>После заявки сервер держит машину 15 минут.</p></article>
            <article><span>04</span><b>Выдача</b><p>У офиса или по адресу к выбранному времени.</p></article>
          </div>
        </section>

        <section className="reviews">
          <div className="reviews-head">
            <h2>Отзывы</h2>
            <p className="rating-line"><Stars value={Math.round(rating)} /> {rating.toFixed(1)}</p>
          </div>
          <div className="review-list">
            {reviews.map((item, index) => (
              <article key={item.date + item.name + index} className="panel review">
                <div>
                  <b>{item.name}</b>
                  <Stars value={item.rating} />
                </div>
                <p>{item.text}</p>
                <span>{formatDate(item.date)}</span>
              </article>
            ))}
          </div>
          {user ? (
            <form className="panel review-form" onSubmit={sendReview}>
              <h3>Оставить отзыв</h3>
              <div className="score-pick">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button type="button" key={value} className={value <= score ? "on" : ""} onClick={() => setScore(value)}>★</button>
                ))}
              </div>
              <textarea value={reviewText} onChange={(event) => setReviewText(event.target.value)} placeholder="Как прошла аренда" />
              <button className="btn" type="submit">Отправить</button>
            </form>
          ) : (
            <p><Link to="/login">Войдите</Link>, чтобы оставить отзыв</p>
          )}
        </section>

        {similar.length > 0 && (
          <section className="similar">
            <h2>Похожие автомобили</h2>
            <div className="fleet">
              {similar.map((item) => <CarCard key={item.car_id} car={item} />)}
            </div>
          </section>
        )}
      </main>
    </>
  )
}

function Stars({ value }) {
  return <span className="stars">{"★★★★★".slice(0, value)}<span>{"★★★★★".slice(value)}</span></span>
}