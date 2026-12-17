import { lazy, Suspense, useEffect, useState } from "react"
import { Link, useLocation, useParams } from "react-router-dom"
import DatePicker from "react-datepicker"
import { ru } from "date-fns/locale"
import "react-datepicker/dist/react-datepicker.css"
import { useFavorites } from "../hooks/useFavorites"
import { useList } from "../hooks/useList"
import { ListState } from "../components/ListState"
import { Header } from "../components/Header"
import { CarCard } from "../components/CarCard"
import { api, carName, daysBetween, formatDate, formatPrice } from "../api"
import { rememberCar } from "../saved"
import { office, osmMap } from "../places"
import { CarImage } from "../components/CarImage"
import { useCar } from "../hooks/useCar"
import { bookingError, extraCost, rentalDetails, useExtras } from "../extras"

const PlacePicker = lazy(() => import("../components/PlacePicker"))
const locations = {
  delivery: { atOffice: "Забрать у офиса", atAddress: "Привезти ко мне", title: "Получение автомобиля", time: "10:00" },
  return_delivery: { atOffice: "Вернуть в офис", atAddress: "Забрать у меня", title: "Возврат автомобиля", time: "19:00" },
}

function toISO(date) {
  if (!date) return ""
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return date.getFullYear() + "-" + month + "-" + day
}

export function Car() {
  const { id } = useParams()
  return <CarDetails key={id} id={id} />
}

function CarDetails({ id }) {
  const { state } = useLocation()
  const draft = state || {}
  const { car, periods, loading, error, checking, availabilityError } = useCar(id)
  const { extras, loading: loadingExtras, error: extrasError, retry } = useExtras()
  const [similar, setSimilar] = useState([])
  const [startDate, setStartDate] = useState(() => draft.start ? new Date(draft.start + "T00:00:00") : null)
  const [endDate, setEndDate] = useState(() => draft.end ? new Date(draft.end + "T00:00:00") : null)
  const [photo, setPhoto] = useState(null)
  const favorites = useFavorites()
  const favorite = favorites.liked(Number(id))
  const [picked, setPicked] = useState(draft.picked || [])
  const reviews = useList("/cars/" + id + "/reviews", 5)
  const [places, setPlaces] = useState(draft.places || {})
  const [picker, setPicker] = useState("")

  useEffect(() => {
    if (!car) return
    rememberCar(car)
    api("/cars").then((list) => {
      const other = (list?.items || list || []).filter((item) => item.car_id !== car.car_id)
      const related = other.filter((item) => item.body_type_id === car.body_type_id || item.rental_class_id === car.rental_class_id)
      setSimilar((related.length ? related : other).slice(0, 3))
    }).catch(() => setSimilar([]))
  }, [car, id])

  if (loading) return <><Header onProfile={favorites.setProfile} /><main className="page"><article className="panel"><p>Загрузка…</p></article></main></>
  if (error || !car) return (
    <>
      <Header onProfile={favorites.setProfile} />
      <main className="page">
        <article className="panel">
          <h1>{error || "Машина не найдена"}</h1>
          <Link className="btn" to="/">В каталог</Link>
        </article>
      </main>
    </>
  )

  const photos = car.photos || []
  const photoIndex = photo ?? Math.max(0, photos.findIndex((item) => item.is_primary))
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" })
  const start = toISO(startDate)
  const end = toISO(endDate)
  const days = start && end ? daysBetween(start, end) : 0
  const unavailable = bookingError(car, periods, start, end)
  const services = rentalDetails(extras, picked, places, days)
  const selectable = extras.filter((item) => !Object.hasOwn(locations, item.code))
  const ready = days > 0 && !unavailable && !checking && !availabilityError && !loadingExtras && !extrasError && !services.error
  const rent = car.price_per_day * days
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
  const count = car.reviews_count ?? reviews.total ?? 0
  const drop = places.delivery
  const mapPoint = drop || office

  function toggleExtra(extraId) {
    setPicked((list) => list.includes(extraId) ? list.filter((item) => item !== extraId) : [...list, extraId])
  }

  function changePlace(code, point) {
    const item = extras.find((extra) => extra.code === code)
    if (point && !picked.includes(item.extra_id)) setPicked([...picked, item.extra_id])
    if (!point) setPicked(picked.filter((id) => id !== item.extra_id))
    setPlaces({ ...places, [code]: point })
    setPicker("")
  }

  const query = new URLSearchParams({ start, end })
  if (picked.length) query.set("extras", picked.join(","))

  return (
    <>
      <Header onProfile={favorites.setProfile} />
      <main className="page car-page">
        <p className="eyebrow"><Link to="/">Автопарк</Link> / {carName(car)}</p>
        <section className="car-layout">
          <div>
            <div className="car-gallery">
              <CarImage car={car} src={photos[photoIndex]?.url} />
              {photos.length > 1 && (
                <>
                  <button type="button" className="gallery-arrow prev" aria-label="Предыдущее фото" onClick={() => setPhoto((photoIndex - 1 + photos.length) % photos.length)}>‹</button>
                  <button type="button" className="gallery-arrow next" aria-label="Следующее фото" onClick={() => setPhoto((photoIndex + 1) % photos.length)}>›</button>
                  <div className="gallery-dots">
                    {photos.map((_, index) => (
                      <button type="button" key={index} aria-label={"Фото " + (index + 1)} aria-pressed={index === photoIndex} className={index === photoIndex ? "on" : ""} onClick={() => setPhoto(index)} />
                    ))}
                  </div>
                </>
              )}
            </div>
            <div className="title-row car-title">
              <div>
                <h1>{carName(car)}</h1>
                <p className="spec">{car.year} · {car.license_plate}</p>
                <p className="rating-line">{count ? <><Stars value={Math.round(rating)} /> {rating.toFixed(1)} · Отзывы ({count})</> : "Пока нет оценок"}</p>
              </div>
              <button type="button" className={favorite ? "fav-inline on" : "fav-inline"} disabled={favorites.disabled} aria-pressed={favorite} onClick={() => favorites.toggle(car)}>
                {favorite ? "В избранном" : "В избранное"}
              </button>
            </div>
            <p className="lead">{car.description || "Конкретный автомобиль, не класс на выбор."}</p>
            <p className="includes">{about}.</p>

            <div className="car-map">
              <iframe key={mapPoint.lat + "-" + mapPoint.lon} title="Карта выдачи" src={osmMap(mapPoint)} loading="lazy" />
              <p>
                {drop
                  ? "Привезти к " + drop.time + ": " + drop.name
                  : "Забрать у офиса: " + office.address}
                {" "}
                <Link to="/contacts">Контакты</Link>
              </p>
            </div>
          </div>

          <aside className="book-card">
            <p className="book-price">{formatPrice(car.price_per_day)} <span>/ сутки</span></p>
            {loadingExtras && <p className="spec">Загружаем услуги…</p>}
            {extrasError && <button className="btn btn-ghost" onClick={retry}>Загрузить услуги ещё раз</button>}
            {Object.entries(locations).map(([code, { atOffice, atAddress }]) => {
              if (!extras.some((item) => item.code === code)) return null
              const point = places[code]
              return (
                <div key={code}>
                  <div className="where">
                    <button type="button" className={!point ? "on" : ""} onClick={() => changePlace(code, null)}>{atOffice}</button>
                    <button type="button" className={point ? "on" : ""} onClick={() => setPicker(code)}>{atAddress}</button>
                  </div>
                  {point && <button type="button" className="place-edit" onClick={() => setPicker(code)}>
                    {point.name} · {point.time} · Изменить
                  </button>}
                </div>
              )
            })}
            {!drop && !places.return_delivery && <p className="spec">{office.address}. {office.hours}</p>}
            {picker && (
              <Suspense fallback={<p>Загружаем карту…</p>}>
                <PlacePicker title={locations[picker].title} defaultTime={locations[picker].time} value={places[picker]}
                  onClose={() => setPicker("")} onSave={(point) => changePlace(picker, point)} />
              </Suspense>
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
                minDate={new Date(today + "T00:00:00")}
                excludeDateIntervals={blocked}
              />
            </div>
            {days > 0 && !unavailable && <p className="book-span">{formatDate(start)} — {formatDate(end)}, {days} дн.</p>}
            {unavailable && <p className="error">{unavailable}</p>}
            {availabilityError && <p className="error">Не удалось проверить даты. Обновите страницу.</p>}
            {services.error && !loadingExtras && !extrasError && (
              <button className="btn btn-ghost" onClick={() => { setPicked([]); setPlaces({}) }}>Сбросить выбор услуг</button>
            )}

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
              {services.selected.map((item) => (
                <div key={item.extra_id}><span>{item.name}</span><span>{ready ? formatPrice(extraCost(item, days)) : "—"}</span></div>
              ))}
              <div className="total-line"><span>Итого</span><b>{ready ? formatPrice(rent + services.total) : "—"}</b></div>
            </div>

            {ready ? (
              <Link className="btn full" to={"/booking/" + car.car_id + "?" + query} state={{ places }}>Оформить заявку</Link>
            ) : (
              <button type="button" className="btn full" disabled>Оформить заявку</button>
            )}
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
            {count > 0 && (
              <p className="rating-line"><Stars value={Math.round(rating)} /> {rating.toFixed(1)} · {count}</p>
            )}
          </div>
          {!reviews.loading && !reviews.error && reviews.items.length === 0 ? (
            <article className="panel">
              <h3>Отзывов пока нет</h3>
              <p className="spec">Здесь появятся отзывы после модерации.</p>
            </article>
          ) : (
            <div className="review-list">
              {reviews.items.map((item) => (
                <article key={item.review_id || item.published_at} className="panel review">
                  <div>
                    <b>{item.author?.name || "Гость"}</b>
                    <Stars value={item.rating} />
                  </div>
                  <p>{item.comment}</p>
                  <span>Аренда — {rentalPeriod(item.rental)} · Опубликовано {formatDate(item.published_at)}</span>
                </article>
              ))}
            </div>
          )}
          <ListState list={reviews} message="Не удалось загрузить отзывы" />
        </section>

        {similar.length > 0 && (
          <section className="similar">
            <h2>Похожие автомобили</h2>
            <div className="fleet">
              {similar.map((item) => <CarCard key={item.car_id} car={item} favorites={favorites} />)}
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

function rentalPeriod({ month, year, duration_days }) {
  const date = new Date(year, month - 1).toLocaleDateString("ru-RU", { month: "long", year: "numeric" })
  const forms = { one: "день", few: "дня", many: "дней" }
  return date + ", " + duration_days + " " + forms[new Intl.PluralRules("ru").select(duration_days)]
}
