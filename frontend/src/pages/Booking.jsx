import { CarImage } from "../components/CarImage"
import { useState } from "react"
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom"
import { Header } from "../components/Header"
import { PageState } from "../components/PageState"
import { api, carName, daysBetween, formatDate, formatPrice, translateError } from "../api"
import { useCar } from "../hooks/useCar"
import { bookingError, extraCost, rentalDetails, useExtras } from "../extras"
import { office } from "../places"
import { payRental } from "../payment"

function paymentError(err) {
  const text = {
    "Extra not found": "Услуга больше недоступна. Проверьте выбор.",
    "Internal server error": "Оплата на сервере не настроена",
    "Payment service unavailable": "Сервис оплаты не запущен",
    "Payment service timeout": "Сервис оплаты не ответил",
    "Invalid payment response": "Сервис оплаты ответил с ошибкой",
    "Failed to create payment": "Не удалось создать платёж",
    "Payment requires manual review": "Платёж нужно сверить вручную",
    "Payment service invalid response": "Сервис оплаты ответил с ошибкой",
    "Payment unavailable": "Оплата сейчас недоступна",
    "Payment not found": "Платёж не найден",
    "Invalid payment data": "Не удалось начать оплату",
    "Rental not found": "Заявка не найдена",
    "Selected dates are unavailable": "Эти даты уже заняты",
    "Selected start date before now": "Дата начала не может быть в прошлом",
    "Car unavailable": "Машина сейчас недоступна",
  }
  return text[err.message] || translateError(err.message)
}

export function Booking() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { car, periods, loading, error, checking, availabilityError } = useCar(id)
  const [sending, setSending] = useState(false)
  const [payError, setPayError] = useState("")
  const [rental, setRental] = useState(null)
  const [changed, setChanged] = useState(false)
  const navigate = useNavigate()
  const { state } = useLocation()
  const { extras, loading: fetching, error: extrasError, retry } = useExtras()
  const start = params.get("start") || ""
  const end = params.get("end") || ""
  const picked = (params.get("extras") || "").split(",").filter(Boolean).map(Number)
  const places = state?.places || {}
  const days = start && end ? daysBetween(start, end) : 0
  const services = rentalDetails(extras, picked, places, days)
  const user = JSON.parse(localStorage.getItem("vela-user") || "null")
  const draft = { start, end, picked, places }
  const estimate = (car?.price_per_day || 0) * days + services.total
  const unavailable = availabilityError ? "Не удалось проверить доступность автомобиля" : bookingError(car, periods, start, end)
  const waiting = !rental && (checking || (picked.length > 0 && fetching))
  const invalid = !rental && (unavailable || (picked.length > 0 && (extrasError || services.error)))
  const details = rental || services.fields
  const selected = rental?.extras || services.selected
  const total = rental?.total_price ?? estimate
  const rent = total - selected.reduce((sum, item) => sum + extraCost(item, days), 0)

  async function onSubmit(event) {
    event.preventDefault()
    if (sending || waiting || invalid || !(days > 0)) return
    setPayError("")
    setSending(true)
    let current = rental
    try {
      if (!current) {
        current = await api("/rentals", "POST", {
          car_id: car.car_id,
          start_date: start,
          end_date: end,
          ...services.fields,
        })
        setRental(current)
        if (current.total_price !== estimate) {
          setChanged(true)
          return
        }
      }
      await payRental(current.rental_id, navigate)
    } catch (err) {
      setPayError((current ? "Заявка VELA-" + current.rental_id + " создана. " : "") + paymentError(err))
    } finally {
      setSending(false)
    }
  }

  return (
    <PageState loading={loading} error={error}>
      {car && (
        <>
          <Header />
          <main className="page">
            <p className="eyebrow"><Link state={rental ? null : draft} to={"/cars/" + car.car_id}>Автомобиль</Link> / Заявка</p>
            <h1>Проверьте заявку</h1>
            <p className="lead">Даты уже выбраны. Здесь только проверка перед оплатой, календарь больше не меняется.</p>
            {!start || !end || !(days > 0) ? (
              <article className="panel">
                <h2>Даты не выбраны</h2>
                <p>Вернитесь к машине и отметьте срок в календаре.</p>
                <Link className="btn" to={"/cars/" + car.car_id}>К машине</Link>
              </article>
            ) : (
              <section className="confirm">
                <article className="panel">
                  <CarImage className="confirm-photo" car={car} />
                  <h2>{carName(car)}</h2>
                  <p className="spec">{[car.year, car.license_plate, car.rental_class_name].filter(Boolean).join(" · ")}</p>
                  <p>{car.description || "Конкретный автомобиль, не класс на выбор."}</p>
                  <ul className="confirm-specs">
                    {[car.body_type_name, car.transmission_name, car.drive_type_name, car.fuel_type_name, car.seats && car.seats + " мест"].filter(Boolean).map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  <p className="price">{formatPrice(rent / days)} / сутки</p>
                </article>

                <form className="panel" onSubmit={onSubmit}>
                  <h2>Что бронируете</h2>
                  <dl className="confirm-rows">
                    <div><dt>Получение</dt><dd>{formatDate(start)}</dd></div>
                    <div><dt>Возврат</dt><dd>{formatDate(end)}</dd></div>
                    <div><dt>Срок</dt><dd>{days} сут.</dd></div>
                    <div><dt>Место получения</dt><dd>{details.delivery_address ? details.delivery_address + " · " + details.delivery_time.slice(0, 5) : office.address}</dd></div>
                    <div><dt>Место возврата</dt><dd>{details.return_address ? details.return_address + " · " + details.return_time.slice(0, 5) : office.address}</dd></div>
                    <div><dt>Водитель</dt><dd>{[user?.name, user?.surname].filter(Boolean).join(" ") || "Не указан"}</dd></div>
                    <div><dt>Телефон</dt><dd>{user?.phone || "Не указан"}</dd></div>
                    <div><dt>Аренда</dt><dd>{formatPrice(rent)}</dd></div>
                    {selected.map((item) => (
                      <div key={item.extra_id}>
                        <dt>{item.name}{item.pricing_type === "per_day" ? " × " + days : ""}</dt>
                        <dd>{formatPrice(extraCost(item, days))}</dd>
                      </div>
                    ))}
                    <div className="confirm-total"><dt>К оплате</dt><dd>{waiting || invalid ? "—" : formatPrice(total)}</dd></div>
                  </dl>
                  <p className="spec">{rental ? "Заявка VELA-" + rental.rental_id + " создана." : "Итог проверит сервер. После создания заявки на оплату есть 15 минут."}</p>
                  {changed && <p role="alert">Стоимость изменилась. Проверьте сумму перед оплатой.</p>}
                  {waiting && <p>Проверяем заявку…</p>}
                  {invalid && !waiting && (unavailable ? <p className="error">{unavailable}</p> : extrasError ? (
                    <button className="btn btn-ghost" type="button" onClick={retry}>Загрузить услуги ещё раз</button>
                  ) : <p className="error">{services.error}</p>)}
                  {payError && <p className="error">{payError}</p>}
                  <button className="btn" disabled={sending || waiting || Boolean(invalid)}>
                    {sending ? "Открываем оплату…" : rental ? (changed ? "Оплатить" : "Повторить оплату") : "Подтвердить и оплатить"}
                  </button>
                  {rental ? <p><Link to="/account">В кабинет</Link></p> : (
                    <p><Link to={"/cars/" + car.car_id} state={draft}>Изменить даты и услуги</Link></p>
                  )}
                </form>
              </section>
            )}
          </main>
        </>
      )}
    </PageState>
  )
}