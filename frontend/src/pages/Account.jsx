import { loadCars } from "../catalog"
import { MyReviews, ReviewBox, reviewStatus } from "../components/MyReviews"
import { CarImage } from "../components/CarImage"
import { ListState } from "../components/ListState"
import { useList } from "../hooks/useList"
import { useFavorites } from "../hooks/useFavorites"
import { payRental } from "../payment"
import { useEffect, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import toast from "react-hot-toast"
import { Header } from "../components/Header"
import { PageState } from "../components/PageState"
import { api, carName, clearUser, formatDate, formatPrice, rentalStatus, saveUser, translateError } from "../api"
import { clearHistory, getHistory } from "../saved"

const menu = [
  ["profile", "Мой профиль"],
  ["orders", "Заявки"],
  ["reviews", "Мои отзывы"],
  ["favorites", "Избранное"],
  ["history", "История просмотров"],
]

function holdExpired(order) {
  if (!order?.hold_expires_at) return false
  return new Date(order.hold_expires_at).getTime() <= Date.now()
}

function canPay(order) {
  const code = order?.status_code
  return (code === "pending_payment" || code === "payment_in_progress") && !holdExpired(order)
}

function orderLabel(order) {
  if (order?.status_code === "pending_payment" && holdExpired(order)) return "Время оплаты вышло"
  return rentalStatus(order)
}

function paymentError(err) {
  const text = {
    "Payment service unavailable": "Сервис оплаты не запущен",
    "Payment service invalid response": "Сервис оплаты ответил с ошибкой",
    "Payment unavailable": "Оплата сейчас недоступна",
    "Payment not found": "Платёж не найден",
    "Invalid payment data": "Не удалось начать оплату",
    "Rental not found": "Заявка не найдена",
  }
  return text[err.message] || translateError(err.message)
}

export function Account() {
  const navigate = useNavigate()
  const favorites = useFavorites()
  const user = favorites.profile
  const orders = useList("/rentals/my")
  const [cars, setCars] = useState({})
  const [tab, setTab] = useState("profile")
  const [profileError, setProfileError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [history, setHistory] = useState([])
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState({ name: "", surname: "", phone: "" })
  const [paying, setPaying] = useState(0)

  function loadSaved() {
    setHistory(getHistory())
  }

  function applyProfile(profile) {
    saveUser(profile)
    favorites.setProfile(profile)
    setDraft({ name: profile.name || "", surname: profile.surname || "", phone: profile.phone || "" })
  }

  useEffect(() => {
    let active = true
    api("/auth/me")
      .then((profile) => { if (active) applyProfile(profile) })
      .catch((error) => {
        if (!active) return
        if (error.status === 401) navigate("/login")
        else setProfileError(true)
      })
      .finally(() => { if (active) setLoading(false) })
    loadCars().then((data) => {
      setCars(Object.fromEntries(data.map((car) => [car.car_id, car])))
    }).catch(() => {})
    loadSaved()
    window.addEventListener("vela-saved", loadSaved)
    return () => {
      active = false
      window.removeEventListener("vela-saved", loadSaved)
    }
  }, [])

  async function logout() {
    try { await api("/auth/logout", "POST") } catch {}
    clearUser()
    toast("Вы вышли")
    navigate("/login")
  }

  async function pay(rentalId) {
    setPaying(rentalId)
    try {
      await payRental(rentalId, navigate)
    } catch (err) {
      setPaying(0)
      toast.error(paymentError(err))
    }
  }

  function cancelEdit() {
    setDraft({
      name: user?.name || "",
      surname: user?.surname || "",
      phone: user?.phone || "",
    })
    setEditing(false)
  }

  async function saveEdit(event) {
    event.preventDefault()
    try {
      await api("/users/" + user.user_id, "PATCH", draft)
      applyProfile({ ...user, ...draft })
      setEditing(false)
      toast("Профиль сохранён")
    } catch (error) {
      toast.error(translateError(error.message))
    }
  }

  function updateReview(review) {
    if (!review) return orders.reload()
    const order = orders.items.find((item) => item.rental_id === review.rental.rental_id)
    if (order) orders.replace("rental_id", { ...order, can_review: false, review })
  }

  const statuses = [
    ["all", "Все"],
    ["pending_payment", "Ожидает предоплаты"],
    ["payment_in_progress", "Оплата"],
    ["pending", "На рассмотрении"],
    ["confirmed", "Подтверждена"],
    ["active", "Активна"],
    ["completed", "Завершена"],
    ["cancelled", "Отменена"],
    ["rejected", "Отклонена"],
  ]

  if (profileError) return (
    <main className="page">
      <p className="error">Не удалось загрузить профиль</p>
      <button className="btn" onClick={() => window.location.reload()}>Повторить</button>
    </main>
  )

  return (
    <PageState loading={loading} error="">
      {user && (
        <>
          <Header profile={user} />
          <main className="page cabinet">
            <aside className="account-menu">
              {menu.map(([id, label]) => (
                <button key={id} type="button" className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
                  {label}
                </button>
              ))}
              <button type="button" className="logout" onClick={logout}>Выйти</button>
            </aside>

            <section className="account-card">
              {tab === "profile" && (
                <>
                  <p className="account-kicker">Ваш профиль</p>
                  <h1>Базовые настройки</h1>
                  <div className="profile-head">
                    <div className="avatar-lg">{(user.name || "?").slice(0, 1)}</div>
                  </div>
                  <form onSubmit={saveEdit}>
                    <div className="field-block">
                      <h2>Личная информация</h2>
                      <ProfileField label="Имя" name="name" value={draft.name} editing={editing} onChange={setDraft} />
                      <ProfileField label="Фамилия" name="surname" value={draft.surname} editing={editing} onChange={setDraft} />
                    </div>
                    <div className="field-block">
                      <h2>Контакты</h2>
                      <ProfileField label="Телефон" name="phone" value={draft.phone} editing={editing} onChange={setDraft} />
                      <div className="field"><span>Почта</span><b>{user.email || "—"}</b></div>
                    </div>
                    {editing ? (
                      <div className="edit-actions">
                        <button className="btn" type="submit">Сохранить</button>
                        <button className="btn btn-ghost" type="button" onClick={cancelEdit}>Отмена</button>
                      </div>
                    ) : (
                      <button className="btn" type="button" onClick={() => setEditing(true)}>Редактировать</button>
                    )}
                  </form>
                </>
              )}

              {tab === "orders" && (
                <>
                  <p className="account-kicker">Аренда</p>
                  <h1>Мои заявки</h1>
                  <div className="status-filters">
                    {statuses.map(([code, label]) => (
                      <button key={code} type="button" className={orders.status === code ? "on" : ""} onClick={() => orders.filter(code)}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {!orders.error && !orders.loading && orders.items.length === 0 && (
                    <div className="empty-center">
                      <h2>{orders.status === "all" ? "Пока у вас нет заявок" : "Заявок с таким статусом нет"}</h2>
                      <p className="lead">Выберите машину в каталоге и отправьте заявку.</p>
                      <Link className="btn" to="/">Найти автомобиль</Link>
                    </div>
                  )}
                  <div className="saved-list">
                    {orders.items.map((order) => (
                      <article key={order.rental_id} className="saved-row">
                        <CarImage car={cars[order.car.car_id] || order.car} />
                        <div>
                          <p className="tag">Заявка-{order.rental_id}</p>
                          <h3>{carName(order.car)}</h3>
                          <p>{formatDate(order.start_date)} — {formatDate(order.end_date)}</p>
                          <p className="spec">{orderLabel(order)}</p>
                          {order.status_code === "pending_payment" && holdExpired(order) && (
                            <p className="spec">15 минут прошли, машина снова свободна. Заявка в списке останется, пока сервер её не отменит.</p>
                          )}
                          {order.extras?.length > 0 && <p className="spec">Услуги — {order.extras.map((item) => item.name).join(", ")}</p>}
                          {order.delivery_address && <p className="spec">Доставка — {order.delivery_address}, {order.delivery_time?.slice(0, 5)}</p>}
                          {order.return_address && <p className="spec">Возврат — {order.return_address}, {order.return_time?.slice(0, 5)}</p>}
                          {order.can_review && !order.review && (
                            <ReviewBox rentalId={order.rental_id} onSaved={updateReview} onConflict={orders.reload} />
                          )}
                          {order.review && <p className="spec">Отзыв — {reviewStatus[order.review.status]} · {order.review.rating}/5</p>}
                        </div>
                        <div className="saved-actions">
                          <b>{formatPrice(order.total_price)}</b>
                          {canPay(order) && (
                            <button className="btn" type="button" disabled={paying === order.rental_id} onClick={() => pay(order.rental_id)}>
                              {paying === order.rental_id ? "Переход…" : "Оплатить"}
                            </button>
                          )}
                          <Link className="btn btn-ghost" to={"/cars/" + (order.car?.car_id || order.car_id)}>К машине</Link>
                        </div>
                      </article>
                    ))}
                  </div>
                  <ListState list={orders} message="Не удалось загрузить заявки" />
                </>
              )}

              {tab === "reviews" && <MyReviews onChange={updateReview} />}

              {tab === "favorites" && (
                <>
                  <p className="account-kicker">Сохранённое</p>
                  <h1>Избранное</h1>
                  <p className="spec">{favorites.items.length} из 10 автомобилей</p>
                  {favorites.items.length === 0 ? (
                    <div className="empty-center">
                      <h2>Пока ничего не сохранено</h2>
                      <p className="lead">Нажмите «В избранное» на странице машины или сердечко в каталоге.</p>
                      <Link className="btn" to="/">В каталог</Link>
                    </div>
                  ) : (
                    <SavedCars items={favorites.items.map((car) => cars[car.car_id] || car)} onRemove={favorites.toggle} disabled={favorites.disabled} />
                  )}
                </>
              )}

              {tab === "history" && (
                <>
                  <div className="account-title">
                    <div>
                      <p className="account-kicker">Недавние</p>
                      <h1>История просмотров</h1>
                    </div>
                    {history.length > 0 && <button type="button" className="btn btn-ghost" onClick={() => { clearHistory(); setHistory([]) }}>Очистить</button>}
                  </div>
                  {history.length === 0 ? (
                    <div className="empty-center">
                      <h2>Вы ещё не открывали машины</h2>
                      <p className="lead">Открытые карточки появятся здесь.</p>
                      <Link className="btn" to="/">В каталог</Link>
                    </div>
                  ) : (
                    <SavedCars items={history} />
                  )}
                </>
              )}
            </section>
          </main>
        </>
      )}
    </PageState>
  )
}

function ProfileField({ label, name, value, editing, onChange }) {
  return (
    <label className="field">
      <span>{label}</span>
      {editing ? (
        <input value={value} onChange={(event) => onChange((current) => ({ ...current, [name]: event.target.value }))} />
      ) : (
        <b>{value || "—"}</b>
      )}
    </label>
  )
}

function SavedCars({ items, onRemove, disabled }) {
  return (
    <div className="saved-list">
      {items.map((car) => (
        <article key={car.car_id} className="saved-row">
          <CarImage car={car} />
          <div>
            <h3>{carName(car)}</h3>
            <p className="spec">{[car.year, car.license_plate, car.body_type_name].filter(Boolean).join(" · ")}</p>
            {car.price_per_day ? <b>{formatPrice(car.price_per_day)} / сутки</b> : null}
          </div>
          <div className="saved-actions">
            <Link className="btn" to={"/cars/" + car.car_id}>Открыть</Link>
            {onRemove && <button type="button" className="btn btn-ghost" disabled={disabled} onClick={() => onRemove(car)}>Убрать</button>}
          </div>
        </article>
      ))}
    </div>
  )
}