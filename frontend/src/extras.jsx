import { useEffect, useState } from "react"
import { api } from "./api"
import { inMoscow, deliveryTimes } from "./places"

export function useExtras() {
  const [extras, setExtras] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(false)
    api("/extras")
      .then((list) => {
        if (!Array.isArray(list)) throw new Error()
        if (active) setExtras(list)
      })
      .catch(() => { if (active) setError(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [attempt])

  return { extras, loading, error, retry: () => setAttempt((n) => n + 1) }
}

export function extraCost(item, days) {
  return item.price * (item.pricing_type === "per_day" ? days : 1)
}

export function rentalDetails(extras, picked, places, days) {
  const selected = extras.filter((item) => picked.includes(item.extra_id))
  const fields = { extras: selected.map((item) => item.extra_id) }
  let error = selected.length !== picked.length ? "Проверьте выбранные услуги" : ""
  for (const code of ["delivery", "return_delivery"]) {
    if (!selected.some((item) => item.code === code)) continue
    const point = places[code]
    if (!point?.address?.trim() || point.address.length > 500 || !inMoscow(point) || !deliveryTimes.includes(point.time)) {
      error = "Выберите место и время " + (code === "delivery" ? "получения" : "возврата")
      continue
    }
    const prefix = code === "delivery" ? "delivery" : "return"
    fields[prefix + "_address"] = point.address
    fields[prefix + "_time"] = point.time
  }
  const total = selected.reduce((sum, item) => sum + extraCost(item, days), 0)
  return { selected, total, fields, error }
}

export function bookingError(car, periods, start, end) {
  if (car?.status && car.status !== "available") return "Машина сейчас недоступна"
  if (!start || !end) return ""
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" })
  if (start < today || end < start) return "Проверьте даты аренды"
  if (periods.some((period) => start <= period.end_date && end >= period.start_date)) {
    return "В выбранный срок машина уже занята"
  }
  return ""
}
