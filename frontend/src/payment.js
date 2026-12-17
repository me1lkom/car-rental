import { api } from "./api"

export async function payRental(id, navigate) {
  const payment = await api("/payments", "POST", { rental_id: id })
  if (payment.status === "pending" && payment.confirmation_url) {
    sessionStorage.setItem("vela-payment-rental", String(id))
    window.location.assign(payment.confirmation_url)
    return
  }
  if (["succeeded", "canceled"].includes(payment.status)) {
    navigate("/payment/return", { replace: true, state: { rentalId: id } })
    return
  }
  throw new Error("Не удалось получить ссылку на оплату")
}
