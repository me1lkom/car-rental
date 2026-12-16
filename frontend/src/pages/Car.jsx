import { CarImage } from "../components/CarImage"
import { lazy, Suspense, useEffect, useState } from "react"
import { Link, useLocation, useParams } from "react-router-dom"
import DatePicker from "react-datepicker"
import { ru } from "date-fns/locale"
import "react-datepicker/dist/react-datepicker.css"
import { Header } from "../components/Header"
import { CarCard } from "../components/CarCard"
import { api, carName, daysBetween, formatDate, formatPrice } from "../api"
import { rememberCar } from "../saved"
import { extraCost, rentalDetails, useExtras } from "../extras"
import { CarReviews, Rating } from "../reviews"
import { office } from "../places"
import { useFavorites } from "../hooks/useFavorites"

const PlacePicker = lazy(() => import("../components/PlacePicker"))
const titles = { delivery: "Получение автомобиля", return_delivery: "Возврат автомобиля" }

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
  const { items, pending, toggle, loading: fetching } = useFavorites()
  const { extras, loading: loadingExtras, error: extrasError, retry } = useExtras()
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" })
  const [car, setCar] = useState(null)
  const [periods, setPeriods] = useState([])
  const [similar, setSimilar] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [startDate, setStartDate] = useState(() => draft.start ? new Date(draft.start + "T00:00:00") : null)
  const [endDate, setEndDate] = useState(() => draft.end ? new Date(draft.end + "T00:00:00") : null)
  const [photoIndex, setPhotoIndex] = useState(0)
  const favorite = items.some((item) => String(item.car_id) === id)
  const [picked, setPicked] = useState(draft.picked || [])
  const [places, setPlaces] = useState(draft.places || {})
  const [picker, setPicker] = useState("")
  const [availabilityError, setAvailabilityError] = useState(false)
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    setLoading(true)
    setError("")
    api("/cars/" + id)
      .then((data) => {
        setCar(data)
        setPhotoIndex(Math.max(0, data.photos?.findIndex((photo) => photo.is_primary) ?? 0))
        rememberCar(data)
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
  }, [id])

  useEffect(() => {
    api("/cars/" + id + "/availability")
      .then((data) => setPeriods(data.unavailable_periods || []))
      .catch(() => setAvailabilityError(true))
      .finally(() => setChecking(false))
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

  const photos = car.photos || []
  const start = toISO(startDate)
  const end = toISO(endDate)
  const days = start && end ? daysBetween(start, end) : 0
  const busy = days > 0 && periods.some((period) => start <= period.end_date && end >= period.start_date)
  const services = rentalDetails(extras, picked, places, days)
  const ready = days > 0 && start >= today && !busy && !checking && !availabilityError && !services.error && car.status === "available"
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

  function toggleExtra(item) {
    const selected = picked.includes(item.extra_id)
    setPicked(selected ? picked.filter((id) => id !== item.extra_id) : [...picked, item.extra_id])
    if (titles[item.code]) {
      if (selected) setPlaces({ ...places, [item.code]: null })
      else setPicker(item.code)
    }
  }

  function closePicker() {
    if (!places[picker]) {
      const item = extras.find((extra) => extra.code === picker)
      setPicked((list) => list.filter((id) => id !== item.extra_id))
    }
    setPicker("")
  }

  const query = new URLSearchParams({ start, end })
  if (picked.length) query.set("extras", picked.join(","))

  return (
    <>
      <Header />
      <main className="page car-page">
        <p className="eyebrow"><Link to="/">Автопарк</Link> / {carName(car)}</p>
        <section className="car-layout">
          <div>
            <div className="car-gallery">
              <CarImage car={car} src={photos[photoIndex]?.url} />
              {photos.length > 1 && (
                <>
                  <button type="button" aria-label="Предыдущее фото" className="gallery-arrow prev" onClick={() => setPhotoIndex((i) => (i - 1 + photos.length) % photos.length)}>‹</button>
                  <button type="button" aria-label="Следующее фото" className="gallery-arrow next" onClick={() => setPhotoIndex((i) => (i + 1) % photos.length)}>›</button>
                  <div className="gallery-dots">
                    {photos.map((_, index) => (
                      <button type="button" key={photos[index].id} aria-label={"Фото " + (index + 1)} aria-pressed={index === photoIndex} className={index === photoIndex ? "on" : ""} onClick={() => setPhotoIndex(index)} />
                    ))}
                  </div>
                </>
              )}
            </div>
            <div className="title-row car-title">
              <div>
                <h1>{carName(car)}</h1>
                <p className="spec">{car.year} · {car.license_plate}</p>
                <Rating car={car} />
              </div>
              <button type="button" className={favorite ? "fav-inline on" : "fav-inline"} aria-pressed={favorite} disabled={fetching || pending.includes(car.car_id)} onClick={() => toggle(car)}>
                {favorite ? "В избранном" : "В избранное"}
              </button>
            </div>
            <p className="lead">{car.description || "Конкретный автомобиль, не класс на выбор."}</p>
            <p className="includes">{about}.</p>

            <p className="spec">{office.address} · <Link to="/contacts">Офис на карте</Link></p>
          </div>

          <aside className="book-card">
            <p className="book-price">{formatPrice(car.price_per_day)} <span>/ сутки</span></p>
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
            {days > 0 && !busy && <p className="book-span">{formatDate(start)} — {formatDate(end)}, {days} дн.</p>}
            {busy && <p className="error">В выбранный срок машина уже занята</p>}

            {availabilityError && <p className="error">Не удалось проверить даты. Обновите страницу.</p>}
            {car.status !== "available" && <p className="error">Машина сейчас недоступна</p>}
            <div className="book-extras">
              <h3>Дополнительные услуги</h3>
              <p className="spec">По умолчанию получение и возврат в офисе.</p>
              {!loadingExtras && !extrasError && !extras.length && <p className="spec">Сейчас нет доступных услуг.</p>}
              {loadingExtras && <p>Загружаем услуги…</p>}
              {extrasError && <button className="btn btn-ghost" onClick={retry}>Загрузить услуги ещё раз</button>}
              {extras.map((item) => {
                const on = picked.includes(item.extra_id)
                const point = places[item.code]
                return (
                  <div key={item.extra_id}>
                    <button type="button" className={on ? "extra on" : "extra"} aria-pressed={on} onClick={() => toggleExtra(item)}>
                      <span>
                        <b>{item.name}</b>
                        <small>+{formatPrice(item.price)} {item.pricing_type === "per_day" ? "/ сутки" : "разово"}</small>
                      </span>
                      <i />
                    </button>
                    {on && titles[item.code] && (
                      <button className="place-edit" onClick={() => setPicker(item.code)}>
                        {point ? point.name + " · " + point.time + " · Изменить" : "Выбрать адрес и время"}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
            {picker && (
              <Suspense fallback={<p>Загружаем карту…</p>}>
                <PlacePicker title={titles[picker]} value={places[picker]} onClose={closePicker}
                  onSave={(point) => {
                    setPlaces({ ...places, [picker]: point })
                    setPicker("")
                  }} />
              </Suspense>
            )}

            <div className="breakdown">
              <div><span>Аренда{days > 0 ? ", " + days + " дн." : ""}</span><span>{days ? formatPrice(rent) : "—"}</span></div>
              {services.selected.map((item) => (
                <div key={item.extra_id}><span>{item.name}</span><span>{days ? formatPrice(extraCost(item, days)) : "—"}</span></div>
              ))}
              <div className="total-line"><span>Итого</span><b>{days ? formatPrice(rent + services.total) : "—"}</b></div>
            </div>
            {services.error && !loadingExtras && (
              <div>
                <p className="error">{services.error}</p>
                {picked.length !== services.selected.length && (
                  <button className="place-edit" onClick={() => setPicked(services.fields.extras)}>Убрать недоступные услуги</button>
                )}
              </div>
            )}
            {ready ? (
              <Link className="btn full" to={"/booking/" + car.car_id + "?" + query} state={{ places }}>Оформить заявку</Link>
            ) : (
              <button className="btn full" disabled>Оформить заявку</button>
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

        <CarReviews car={car} />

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
