import { useEffect, useState } from "react"
import { Link, useParams } from "react-router-dom"
import DatePicker from "react-datepicker"
import { ru } from "date-fns/locale"
import "react-datepicker/dist/react-datepicker.css"
import toast from "react-hot-toast"
import { Header } from "../components/Header"
import { CarCard } from "../components/CarCard"
import { api, carImage, carName, formatDate, formatPrice, readUser } from "../api"
import { rememberCar } from "../saved"
import { deliveryTimes, findAddress, inMoscow, office, osmMap } from "../places"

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
  const [extras, setExtras] = useState([])
  const [delivery, setDelivery] = useState(false)
  const [returnHome, setReturnHome] = useState(false)
  const [returnTime, setReturnTime] = useState("19:00")
  const [place, setPlace] = useState("")
  const [drop, setDrop] = useState(null)
  const [addressError, setAddressError] = useState("")
  const [returnPlace, setReturnPlace] = useState("")
  const [returnDrop, setReturnDrop] = useState(null)
  const [returnAddressError, setReturnAddressError] = useState("")
  const [time, setTime] = useState("10:00")

  useEffect(() => {
    setLoading(true)
    setError("")
    api("/cars/" + id)
      .then((data) => {
        setCar(data)
        rememberCar(data)
        const me = readUser()
        setFavorite(Boolean(me?.favorite_cars?.some((item) => String(item.car_id) === String(data.car_id))))
        setLoading(false)
        api("/cars/" + id + "/reviews")
          .then((list) => setReviews(Array.isArray(list) ? list : list?.items || []))
          .catch(() => setReviews([]))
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
    api("/extras")
      .then((list) => setExtras(Array.isArray(list) ? list : []))
      .catch(() => setExtras([]))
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
  const deliveryExtra = extras.find((item) => item.code === "delivery")
  const returnExtra = extras.find((item) => item.code === "return_delivery")
  const selectable = extras.filter((item) => item.code !== "delivery" && item.code !== "return_delivery")
  const bring = (delivery && deliveryExtra ? deliveryExtra.price : 0) + (returnHome && returnExtra ? returnExtra.price : 0)
  const canBring = (!delivery || Boolean(drop)) && (!returnHome || Boolean(returnDrop))
  const ready = days > 0 && !busy && canBring
  const rent = (car.price_per_day || 0) * Math.max(days, 0)
  const extraCost = (item) => item.pricing_type === "fixed" ? item.price : item.price * Math.max(days, 0)
  const pickedExtras = selectable.filter((item) => picked.includes(item.extra_id))
  const servicesTotal = pickedExtras.reduce((sum, item) => sum + extraCost(item), 0)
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
  const rating = Number(car.average_rating || 0)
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
      setAddressError("Такой адрес не найден. Пишите без сокращений: Сумская 6к4")
    }
  }

  function changeReturnPlace(event) {
    setReturnPlace(event.target.value)
    setReturnDrop(null)
    setReturnAddressError("")
  }

  async function showReturnPlace() {
    const query = returnPlace.trim()
    if (query.length < 8 || !/\d/.test(query)) {
      setReturnDrop(null)
      setReturnAddressError("Напишите улицу и номер дома")
      return
    }
    try {
      const found = await findAddress(query + ", Москва")
      if (!inMoscow(found)) {
        setReturnDrop(null)
        setReturnAddressError("Адрес должен быть в Москве")
        return
      }
      setReturnAddressError("")
      setReturnDrop(found)
    } catch {
      setReturnDrop(null)
      setReturnAddressError("Такой адрес не найден. Пишите без сокращений: Сумская 6к4")
    }
  }

  async function onFavorite() {
    if (!readUser()) {
      toast.error("Войдите, чтобы сохранить машину")
      return
    }
    try {
      const result = await api("/cars/favorite", "POST", { car_id: car.car_id })
      setFavorite(Boolean(result.is_favorite))
    } catch (error) {
      toast.error(error.message === "Too many cars in favorites" ? "В избранном уже 10 машин" : error.message)
    }
  }

  const query = new URLSearchParams()
  if (ready) {
    query.set("start", start)
    query.set("end", end)
  }
  const extraIds = [...picked]
  if (delivery && deliveryExtra) extraIds.push(deliveryExtra.extra_id)
  if (returnHome && returnExtra) extraIds.push(returnExtra.extra_id)
  if (extraIds.length) query.set("extras", extraIds.join(","))
  if (delivery && ready) {
    query.set("delivery", "1")
    query.set("place", drop.name)
    query.set("time", time.length === 5 ? time + ":00" : time)
  }
  if (returnHome && ready) {
    query.set("return", "1")
    query.set("returnPlace", returnDrop.name)
    query.set("returnTime", returnTime.length === 5 ? returnTime + ":00" : returnTime)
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
              <button type="button" className={favorite ? "fav-inline on" : "fav-inline"} onClick={onFavorite}>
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
            <div className="where">
              <button type="button" className={!returnHome ? "on" : ""} onClick={() => setReturnHome(false)}>Вернуть в офис</button>
              <button type="button" className={returnHome ? "on" : ""} onClick={() => setReturnHome(true)}>Забрать у меня</button>
            </div>
            {delivery && (
              <div className="bring">
                <p className="spec">Адрес получения</p>
                <input className={addressError ? "bad" : ""} value={place} onChange={changePlace} placeholder="Куда привезти, например Сумская 6к4" />
                {addressError && <p className="field-error">{addressError}</p>}
                {drop && <p className="field-ok">Нашли: {drop.name}</p>}
                <select value={time} onChange={(event) => setTime(event.target.value)}>
                  {deliveryTimes.map((item) => <option key={item}>{item}</option>)}
                </select>
                <button type="button" className="btn btn-ghost" onClick={showPlace}>Проверить адрес получения</button>
              </div>
            )}
            {returnHome && (
              <div className="bring">
                <p className="spec">Адрес возврата</p>
                <input className={returnAddressError ? "bad" : ""} value={returnPlace} onChange={changeReturnPlace} placeholder="Откуда забрать, например Ленина 12" />
                {returnAddressError && <p className="field-error">{returnAddressError}</p>}
                {returnDrop && <p className="field-ok">Нашли: {returnDrop.name}</p>}
                <select value={returnTime} onChange={(event) => setReturnTime(event.target.value)}>
                  {deliveryTimes.map((item) => <option key={"back-" + item}>{item}</option>)}
                </select>
                <button type="button" className="btn btn-ghost" onClick={showReturnPlace}>Проверить адрес возврата</button>
              </div>
            )}
            {!delivery && !returnHome && (
              <p className="spec">{office.address}. {office.hours}</p>
            )}
            {(delivery || returnHome)}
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
              {selectable.map((item) => (
                <button type="button" key={item.extra_id} className={picked.includes(item.extra_id) ? "extra on" : "extra"} onClick={() => toggleExtra(item.extra_id)}>
                  <span>
                    <b>{item.name}</b>
                    <small>+{formatPrice(item.price)}{item.pricing_type === "per_day" ? " / сутки" : ""}</small>
                  </span>
                  <i />
                </button>
              ))}
            </div>

            <div className="breakdown">
              <div><span>Аренда{ready ? ", " + days + " дн." : ""}</span><span>{ready ? formatPrice(rent) : "—"}</span></div>
              {pickedExtras.map((item) => (
                <div key={item.extra_id}><span>{item.name}</span><span>{ready ? formatPrice(extraCost(item)) : "—"}</span></div>
              ))}
              {delivery && deliveryExtra && <div><span>Доставка к {time}</span><span>{formatPrice(deliveryExtra.price)}</span></div>}
              {returnHome && returnExtra && <div><span>Возврат к {returnTime}</span><span>{formatPrice(returnExtra.price)}</span></div>}
              <div className="total-line"><span>Итого</span><b>{ready ? formatPrice(rent + servicesTotal + bring) : "—"}</b></div>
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
            {reviews.length > 0 && (
              <p className="rating-line"><Stars value={Math.round(rating)} /> {rating.toFixed(1)} · {reviews.length}</p>
            )}
          </div>
          {reviews.length === 0 ? (
            <article className="panel">
              <h3>Отзывов пока нет</h3>
              <p className="spec">Когда кто-то завершит аренду этой машины, отзыв появится здесь.</p>
            </article>
          ) : (
            <div className="review-list">
              {reviews.map((item) => (
                <article key={item.review_id || item.published_at} className="panel review">
                  <div>
                    <b>{item.author?.name || "Гость"}</b>
                    <Stars value={item.rating} />
                  </div>
                  <p>{item.comment}</p>
                  <span>{formatDate(item.published_at)}</span>
                </article>
              ))}
            </div>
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