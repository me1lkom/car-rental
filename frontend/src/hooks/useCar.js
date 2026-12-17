import { useEffect, useState } from "react"
import { api } from "../api"

export function useCar(id) {
  const [car, setCar] = useState(null)
  const [periods, setPeriods] = useState([])
  const [checking, setChecking] = useState(true)
  const [availabilityError, setAvailabilityError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    if (!id) return
    let active = true
    setChecking(true)
    setAvailabilityError(false)
    setLoading(true)
    setError("")
    api("/cars/" + id)
      .then((data) => {
        if (!active) return
        setCar(data)
        setLoading(false)
      })
      .catch((err) => {
        if (!active) return
        setError(err.status === 404 ? "Машина не найдена" : "Не удалось загрузить машину")
        setLoading(false)
      })
    api("/cars/" + id + "/availability")
      .then((data) => {
        if (!Array.isArray(data.unavailable_periods)) throw new Error()
        if (active) setPeriods(data.unavailable_periods)
      })
      .catch(() => { if (active) setAvailabilityError(true) })
      .finally(() => { if (active) setChecking(false) })
    return () => { active = false }
  }, [id])

  return { car, periods, loading, error, checking, availabilityError }
}