import { useEffect, useState } from "react"
import { Link, useParams, useSearchParams } from "react-router-dom"
import { Header } from "../components/Header"
import { PageState } from "../components/PageState"
import { api, carImage, carName, daysBetween, formatDate, formatPrice, translateError } from "../api"
import { useCar } from "../hooks/useCar"

const office = "Москва, проспект Вернадского, 78"

function paymentError(err) {
  const text = {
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
  const { car, loading, error } = useCar(id)
  const [sending, setSending] = useState(false)
  const [payError, setPayError] = useState("")
  const [rentalId, setRentalId] = useState(null)
  const [extras, setExtras] = useState([])
  const start = params.get("start") || ""
  const end = params.get("end") || ""
  const delivery = params.get("delivery") === "1"
  const returnHome = params.get("return") === "1"
  const place = params.get("place") || ""
  const time = params.get("time") || ""
  const returnPlace = params.get("returnPlace") || ""
  const returnTime = params.get("returnTime") || ""
  const extraIds = (params.get("extras") || "").split(",").filter(Boolean).map(Number)
  const user = JSON.parse(localStorage.getItem("vela-user") || "null")
  const days = start && end ? daysBetween(start, end) : 0
  const where = delivery && place ? place + (time ? ", к " + time : "") : office
  const back = returnHome && returnPlace ? returnPlace + (returnTime ? ", к " + returnTime : "") : office
  const chosen = extras.filter((item) => extraIds.includes(item.extra_id))

  useEffect(() => {
    api("/extras").then((list) => setExtras(Array.isArray(list) ? list : [])).catch(() => setExtras([]))
  }, [])

  async function onSubmit(event) {
    event.preventDefault()
    if (!start || !end || days < 1) return
    setPayError("")
    setSending(true)
    let currentId = rentalId
    if (!currentId) {
      try {
        const body = {
          car_id: Number(car.car_id),
          start_date: start,
          end_date: end,
        }
        if (extraIds.length) body.extras = extraIds
        if (delivery && place) {
          body.delivery_address = place
          body.delivery_time = time || "10:00:00"
        }
        if (returnHome && returnPlace) {
          body.return_address = returnPlace
          body.return_time = returnTime || "19:00:00"
        }
        const rental = await api("/rentals", "POST", body)
        currentId = rental.rental_id
        setRentalId(currentId)
      } catch (err) {
        setSending(false)
        setPayError(paymentError(err))
        return
      }
    }
    try {
      const payment = await api("/payments", "POST", { rental_id: currentId })
      if (payment?.confirmation_url) {
        window.location.href = payment.confirmation_url
        return
      }
      if (payment?.status === "succeeded") {
        window.location.href = "/payment/return"
        return
      }
      throw new Error("Ссылка ЮKassa не пришла. Проверьте, что сервис оплаты запущен")
    } catch (err) {
      setSending(false)
      setPayError("Заявка VELA-" + currentId + " создана, но страница оплаты не открылась: " + paymentError(err))
    }
  }

  return (
    <PageState loading={loading} error={error}>
      {car && (
        <>
          <Header />
          <main className="page">
            <p className="eyebrow"><Link to={"/cars/" + car.car_id}>Автомобиль</Link> / Заявка</p>
            <h1>Проверьте заявку</h1>
            <p className="lead">Даты уже выбраны. Здесь только проверка перед оплатой, календарь больше не меняется.</p>
            {!start || !end ? (
              <article className="panel">
                <h2>Даты не выбраны</h2>
                <p>Вернитесь к машине и отметьте срок в календаре.</p>
                <Link className="btn" to={"/cars/" + car.car_id}>К машине</Link>
              </article>
            ) : (
              <section className="confirm">
                <article className="panel">
                  <img className="confirm-photo" src={carImage(car)} alt={carName(car)} />
                  <h2>{carName(car)}</h2>
                  <p className="spec">{[car.year, car.license_plate, car.rental_class_name].filter(Boolean).join(" · ")}</p>
                  <p>{car.description || "Конкретный автомобиль, не класс на выбор."}</p>
                  <ul className="confirm-specs">
                    {[car.body_type_name, car.transmission_name, car.drive_type_name, car.fuel_type_name, car.seats && car.seats + " мест"].filter(Boolean).map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  <p className="price">{formatPrice(car.price_per_day)} / сутки</p>
                </article>

                <form className="panel" onSubmit={onSubmit}>
                  <h2>Что бронируете</h2>
                  <dl className="confirm-rows">
                    <div><dt>Получение</dt><dd>{formatDate(start)}</dd></div>
                    <div><dt>Возврат</dt><dd>{formatDate(end)}</dd></div>
                    <div><dt>Срок</dt><dd>{days} сут.</dd></div>
                    <div><dt>Место получения</dt><dd>{where}</dd></div>
                    <div><dt>Место возврата</dt><dd>{back}</dd></div>
                    <div><dt>Водитель</dt><dd>{[user?.name, user?.surname].filter(Boolean).join(" ") || "Не указан"}</dd></div>
                    <div><dt>Телефон</dt><dd>{user?.phone || "Не указан"}</dd></div>
                    {chosen.map((item) => (
                      <div key={item.extra_id}><dt>{item.name}</dt><dd>{formatPrice(item.price)}{item.pricing_type === "per_day" ? " / сутки" : ""}</dd></div>
                    ))}
                    <div><dt>Аренда</dt><dd>{formatPrice((car.price_per_day || 0) * days)}</dd></div>
                    <div className="confirm-total"><dt>К оплате</dt><dd>{formatPrice((car.price_per_day || 0) * days)}</dd></div>
                  </dl>
                  <p className="spec">Сумму считает сервер. Кнопка открывает оплату ЮKassa. Если ссылка не пришла, сервис оплаты не запущен.</p>
                  {payError && <p className="error">{payError}</p>}
                  <button className="btn" disabled={sending}>{sending ? "Открываем оплату…" : rentalId ? "Повторить оплату" : "Подтвердить и оплатить"}</button>
                  <p><Link to={"/cars/" + car.car_id}>Изменить даты</Link></p>
                </form>
              </section>
            )}
          </main>
        </>
      )}
    </PageState>
  )
}