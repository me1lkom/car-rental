import { useEffect, useState } from "react"
import { Link, useLocation } from "react-router-dom"
import { Header } from "../components/Header"
import { api, carName, formatDate, formatPrice, rentalStatus } from "../api"

export function PaymentReturn() {
  const { state } = useLocation()
  const id = state?.rentalId || sessionStorage.getItem("vela-payment-rental")
  const [last, setLast] = useState(null)
  const [error, setError] = useState("")

  useEffect(() => {
    if (!id) {
      setError("Проверьте статус оплаты в личном кабинете")
      return
    }
    let timer
    let active = true
    async function check(attempt) {
      try {
        const rental = await api("/rentals/" + id)
        if (!active) return
        setLast(rental)
        if (rental.status_code === "payment_in_progress" && attempt < 5) {
          timer = setTimeout(() => check(attempt + 1), 3000)
        }
      } catch {
        if (active) setError("Не удалось проверить оплату")
      }
    }
    check(0)
    return () => { active = false; clearTimeout(timer) }
  }, [id])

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
              {last.status_code === "payment_in_progress" && <p className="spec">Ждём подтверждения оплаты. Статус можно проверить в кабинете.</p>}
            </>
          )}
          <Link className="btn" to="/account">В кабинет</Link>
        </article>
      </main>
    </>
  )
}