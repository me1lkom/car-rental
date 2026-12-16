import { createContext, useContext, useEffect, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import toast from "react-hot-toast"
import { api, readUser } from "../api"

const Favorites = createContext({ items: [], pending: [] })

export function FavoritesProvider({ children }) {
  const [user, setUser] = useState(null)
  const [items, setItems] = useState([])
  const [pending, setPending] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const revision = useRef(0)
  const busy = useRef(new Set())
  const ownerId = useRef(null)
  const navigate = useNavigate()
  const location = useLocation()

  async function load() {
    const current = ++revision.current
    setError(false)
    const account = readUser()
    if (ownerId.current !== account?.user_id) {
      ownerId.current = account?.user_id
      setUser(account)
      setItems([])
      setLoading(true)
    }
    if (!account) {
      setItems([])
      setUser(null)
      setLoading(false)
      return
    }
    try {
      const profile = await api("/auth/me")
      if (current !== revision.current) return
      setUser(profile)
      setItems(profile.favorite_cars || [])
    } catch (err) {
      if (current === revision.current) setError(err.status !== 401)
    } finally {
      if (current === revision.current) setLoading(false)
    }
  }

  useEffect(() => {
    function refresh() {
      if (!busy.current.size) load()
    }
    function changed(event) {
      if (event.key === "vela-user") load()
    }
    load()
    window.addEventListener("vela-user", load)
    window.addEventListener("storage", changed)
    window.addEventListener("focus", refresh)
    return () => {
      revision.current++
      window.removeEventListener("vela-user", load)
      window.removeEventListener("storage", changed)
      window.removeEventListener("focus", refresh)
    }
  }, [])

  async function toggle(car) {
    const id = car.car_id
    const owner = readUser()?.user_id
    if (!owner) {
      toast("Войдите, чтобы сохранить автомобиль")
      navigate("/login", { state: { from: location.pathname + location.search } })
      return
    }
    if (busy.current.has(id)) return
    busy.current.add(id)
    setPending([...busy.current])
    revision.current++
    try {
      const result = await api("/cars/favorite", "POST", { car_id: id })
      if (readUser()?.user_id !== owner) return
      setItems((list) => {
        const rest = list.filter((item) => item.car_id !== id)
        return result.is_favorite ? [car, ...rest] : rest
      })
      toast.success(result.is_favorite ? "Добавлено в избранное" : "Убрано из избранного")
    } catch (err) {
      toast.error(err.status === 409 ? "В избранном может быть до 10 машин" :
        err.status === 401 ? "Войдите снова" : "Не удалось изменить избранное")
    } finally {
      busy.current.delete(id)
      setPending([...busy.current])
      if (!busy.current.size) load()
    }
  }

  return (
    <Favorites.Provider value={{ user, items, pending, toggle, loading, error, reload: load }}>
      {children}
    </Favorites.Provider>
  )
}

export function useFavorites() {
  return useContext(Favorites)
}
