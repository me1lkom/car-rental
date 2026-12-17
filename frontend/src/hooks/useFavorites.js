import { useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import toast from "react-hot-toast"
import { api, saveUser } from "../api"

export function useFavorites() {
  const navigate = useNavigate()
  const location = useLocation()
  const [profile, setProfile] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const items = profile?.favorite_cars || []

  function liked(id) {
    return items.some((item) => item.car_id === id)
  }

  async function toggle(car) {
    if (busy || profile === undefined) return
    if (!profile) {
      navigate("/login", { state: { from: location.pathname, draft: location.state } })
      return
    }
    setBusy(true)
    try {
      const result = await api("/cars/favorite", "POST", { car_id: car.car_id })
      const others = items.filter((item) => item.car_id !== car.car_id)
      const next = { ...profile, favorite_cars: result.is_favorite ? [car, ...others] : others }
      setProfile(next)
      saveUser(next)
    } catch (error) {
      toast.error(error.status === 409 ? "В избранном уже 10 машин" : "Не удалось изменить избранное")
    } finally {
      setBusy(false)
    }
  }

  return { profile, setProfile, items, liked, toggle, disabled: busy || profile === undefined }
}
