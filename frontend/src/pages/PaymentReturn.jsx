import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { Header } from "../components/Header"
import { api, carName, formatDate, formatPrice, rentalStatus } from "../api"

export function PaymentReturn() {
  const [orders, setOrders] = useState([])
  const [error, setError] = useState("")

  useEffect(() => {
    api("/rentals/my")
      .then((data) => setOrders(Array.isArray(data) ? data : data?.items || []))
      .catch(() => setError("Не удалось проверить оплату"))
  }, [])

  const last = orders[0]

  return (
    <>
      <Header />
      <main className="page">
        <article className="panel">
          <h1>Оплата</h1>
          {error && <p className="error">{error}</p>}
          {!error && !last && <p>Проверяем заявку…</p>}
          {last && (
            <>
              <p>Заявка VELA-{last.rental_id}: {rentalStatus(last)}</p>
              {last.car && <p>{carName(last.car)}</p>}
              <p>{formatDate(last.start_date)} — {formatDate(last.end_date)}</p>
              <p>{formatPrice(last.total_price)}</p>
              <p className="spec">Если статус ещё «ожидает оплату», уведомление от ЮKassa до сервера не дошло.</p>
            </>
          )}
          <Link className="btn" to="/account">В кабинет</Link>
        </article>
      </main>
    </>
  )
}