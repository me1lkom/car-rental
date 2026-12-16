import { MyReviews, OrderReview } from "../components/OrderReview"
import { payRental } from "../payment"
import { useFavorites } from "../hooks/useFavorites"
import { useEffect, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import toast from "react-hot-toast"
import { Header } from "../components/Header"
import { PageState } from "../components/PageState"
import { api, canManage, carImage, carName, clearUser, formatDate, formatPrice, rentalStatus, saveUser, translateError } from "../api"
import { clearHistory, getDocuments, getHistory, getProfile, saveDocument, saveProfile, shrinkImage } from "../saved"

const menu = [
  ["profile", "Мой профиль"],
  ["documents", "Проверка документов"],
  ["orders", "Заявки"],
  ["reviews", "Отзывы"],
  ["favorites", "Избранное"],
  ["history", "История просмотров"],
]

const docs = [
  ["passport", "Паспорт", [
    ["passport1", "Первый разворот", "ФИО и место выдачи"],
    ["passport2", "Второй разворот", "Прописка"],
  ]],
  ["license", "Водительское удостоверение", [
    ["license1", "Первая сторона", "Личные данные"],
    ["license2", "Вторая сторона", "Категории"],
  ]],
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
  const [user, setUser] = useState(null)
  const [more, setMore] = useState(false)
  const [fetchingOrders, setFetchingOrders] = useState(false)
  const [orders, setOrders] = useState([])
  const [tab, setTab] = useState("profile")
  const [status, setStatus] = useState("Все")
  const [ordersError, setOrdersError] = useState("")
  const [loading, setLoading] = useState(true)
  const { items: favorites, toggle, pending, error: favoriteError, reload, loading: fetching } = useFavorites()
  const [details, setDetails] = useState({})

  useEffect(() => {
    if (tab !== "favorites") return
    let active = true
    for (const { car_id } of favorites) {
      if (details[car_id]) continue
      api("/cars/" + car_id).then((car) => {
        if (active) setDetails((old) => ({ ...old, [car_id]: car }))
      }).catch(() => {})
    }
    return () => { active = false }
  }, [tab, favorites])
  const [history, setHistory] = useState([])
  const [documents, setDocuments] = useState({})
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState({ name: "", surname: "", phone: "" })
  const [paying, setPaying] = useState(0)

  function loadSaved() {
    setHistory(getHistory())
    setDocuments(getDocuments())
  }

  useEffect(() => {
    api("/auth/me")
      .then((profile) => {
        const local = getProfile()
        const next = { ...profile, ...local, email: profile.email }
        saveUser(next)
        setUser(next)
        setDraft({ name: next.name || "", surname: next.surname || "", phone: next.phone || "" })
      })
      .catch(() => navigate("/login"))
      .finally(() => setLoading(false))
    loadOrders()
    loadSaved()
    window.addEventListener("vela-saved", loadSaved)
    return () => window.removeEventListener("vela-saved", loadSaved)
  }, [])

  async function loadOrders(offset = 0) {
    setFetchingOrders(true)
    setOrdersError("")
    try {
      const data = await api("/rentals/my" + (offset ? "?offset=" + offset : ""))
      const rows = Array.isArray(data) ? data : data.items
      setOrders((current) => offset ? [...current, ...rows] : rows)
      setMore(Boolean(data.pagination?.has_more))
    } catch {
      if (offset) toast.error("Не удалось загрузить следующие заявки")
      else setOrdersError("Не удалось загрузить заявки")
    } finally {
      setFetchingOrders(false)
    }
  }

  function saveReview(review) {
    setOrders((current) => current.map((order) => order.rental_id === review.rental.rental_id
      ? { ...order, can_review: false, review } : order))
  }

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

  async function onAvatar(event) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    try {
      const avatar = await shrinkImage(file, 240)
      saveProfile({ avatar })
      setUser((current) => ({ ...current, avatar }))
      toast("Фото обновлено")
    } catch {
      toast.error("Не удалось прочитать фото")
    }
  }

  function saveEdit(event) {
    event.preventDefault()
    const saved = saveProfile(draft)
    const next = { ...user, ...saved, email: user.email }
    saveUser(next)
    setUser(next)
    setEditing(false)
    toast("Профиль сохранён")
  }

  async function onDocument(key, event) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    try {
      const image = await shrinkImage(file)
      saveDocument(key, image)
      setDocuments((current) => ({ ...current, [key]: image }))
    } catch {
      toast.error("Не удалось прочитать фото")
    }
  }

  const statuses = ["Все", ...new Set(orders.map((order) => orderLabel(order)))]
  const visibleOrders = status === "Все" ? orders : orders.filter((order) => orderLabel(order) === status)
  const uploaded = ["passport1", "passport2", "license1", "license2"].filter((key) => documents[key]).length

  return (
    <PageState loading={loading} error="">
      {user && (
        <>
          <Header />
          <main className="page cabinet">
            <aside className="account-menu">
              {menu.map(([id, label]) => (
                <button key={id} type="button" className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
                  {label}
                </button>
              ))}
              {canManage(user) && <button type="button" onClick={() => navigate("/admin")}>Управление</button>}
              <button type="button" className="logout" onClick={logout}>Выйти</button>
            </aside>

            <section className="account-card">
              {tab === "profile" && (
                <>
                  <p className="account-kicker">Ваш профиль</p>
                  <h1>Базовые настройки</h1>
                  <div className="profile-head">
                    <div className="avatar-lg">
                      {user.avatar ? <img src={user.avatar} alt="" /> : (user.name || "?").slice(0, 1)}
                    </div>
                    <label className="photo-btn">
                      {user.avatar ? "Изменить фотографию" : "Добавить фотографию"}
                      <input type="file" accept="image/*" hidden onChange={onAvatar} />
                    </label>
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
                        <button className="btn btn-ghost" type="button" onClick={() => setEditing(false)}>Отмена</button>
                      </div>
                    ) : (
                      <button className="btn" type="button" onClick={() => setEditing(true)}>Редактировать</button>
                    )}
                  </form>
                </>
              )}

              {tab === "documents" && (
                <>
                  <h1>Личные документы</h1>
                  <p className="lead">Нужны паспорт и водительское удостоверение. Нажмите на карточку и выберите фото.</p>
                  <p className={uploaded === 4 ? "doc-banner ok" : "doc-banner"}>
                    {uploaded === 4 ? "Все документы загружены" : "Загружено " + uploaded + " из 4"}
                  </p>
                  {docs.map(([id, title, slots]) => (
                    <div key={id} className="field-block">
                      <h2>{title}</h2>
                      <div className="doc-grid">
                        {slots.map(([key, label, hint]) => (
                          <label key={key} className="doc-slot">
                            {documents[key] ? <img src={documents[key]} alt="" /> : <span>{hint}</span>}
                            <b>{label}{documents[key] ? " ✓" : ""}</b>
                            <input type="file" accept="image/*" hidden onChange={(event) => onDocument(key, event)} />
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </>
              )}

              {tab === "orders" && (
                <>
                  <p className="account-kicker">Аренда</p>
                  <h1>Мои заявки</h1>
                  {ordersError && <p className="error">{ordersError}</p>}
                  {!ordersError && orders.length > 0 && (
                    <div className="status-filters">
                      {statuses.map((item) => (
                        <button key={item} type="button" className={status === item ? "on" : ""} onClick={() => setStatus(item)}>
                          {item}
                        </button>
                      ))}
                    </div>
                  )}
                  {!ordersError && !fetchingOrders && visibleOrders.length === 0 && (
                    <div className="empty-center">
                      <h2>Пока у вас нет заявок</h2>
                      <p className="lead">Выберите машину в каталоге и отправьте заявку.</p>
                      <Link className="btn" to="/">Найти автомобиль</Link>
                    </div>
                  )}
                  <div className="saved-list">
                    {visibleOrders.map((order) => (
                      <article key={order.rental_id} className="saved-row">
                        <img src={carImage(order.car)} alt={carName(order.car)} />
                        <div>
                          <p className="tag">VELA-{order.rental_id}</p>
                          <h3>{carName(order.car)}</h3>
                          <p>{formatDate(order.start_date)} — {formatDate(order.end_date)}</p>
                          <p className="spec">{orderLabel(order)}</p>
                          {order.extras?.length > 0 && <p className="spec">{order.extras.map((item) => item.name).join(" · ")}</p>}
                          {order.delivery_address && <p>Получение в {order.delivery_time?.slice(0, 5)} · {order.delivery_address}</p>}
                          {order.return_address && <p>Возврат в {order.return_time?.slice(0, 5)} · {order.return_address}</p>}
                          {order.status_code === "pending_payment" && holdExpired(order) && (
                            <p className="spec">15 минут прошли, машина снова свободна. Заявка в списке останется, пока сервер её не отменит.</p>
                          )}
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
                        <OrderReview order={order} onSave={saveReview} onConflict={() => loadOrders()} />
                      </article>
                    ))}
                  </div>
                  {more && <button className="btn btn-ghost" disabled={fetchingOrders} onClick={() => loadOrders(orders.length)}>Ещё заявки</button>}
                </>
              )}

              {tab === "reviews" && <MyReviews onSave={saveReview} />}

              {tab === "favorites" && (
                <>
                  <p className="account-kicker">Сохранённое</p>
                  <h1>Избранное</h1>
                  {fetching ? <p>Загрузка…</p> : favoriteError ? (
                    <button className="btn btn-ghost" onClick={reload}>Загрузить избранное ещё раз</button>
                  ) : favorites.length === 0 ? (
                    <div className="empty-center">
                      <h2>Пока ничего не сохранено</h2>
                      <p className="lead">Нажмите «В избранное» на странице машины или сердечко в каталоге.</p>
                      <Link className="btn" to="/">В каталог</Link>
                    </div>
                  ) : (
                    <>
                      <p className="spec">{favorites.length} из 10 автомобилей</p>
                      <SavedCars items={favorites.map((car) => details[car.car_id] || car)} onRemove={toggle} pending={pending} />
                    </>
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
                    {history.length > 0 && <button type="button" className="btn btn-ghost" onClick={clearHistory}>Очистить</button>}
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

function SavedCars({ items, onRemove, pending = [] }) {
  return (
    <div className="saved-list">
      {items.map((car) => (
        <article key={car.car_id} className="saved-row">
          <img src={carImage(car)} alt={carName(car)} />
          <div>
            <h3>{carName(car)}</h3>
            <p className="spec">{[car.year, car.body_type_name].filter(Boolean).join(" · ")}</p>
            {car.price_per_day != null && <b>{formatPrice(car.price_per_day)} / сутки</b>}
          </div>
          <div className="saved-actions">
            <Link className="btn" to={"/cars/" + car.car_id}>Открыть</Link>
            {onRemove && <button type="button" className="btn btn-ghost" disabled={pending.includes(car.car_id)} onClick={() => onRemove(car)}>Убрать</button>}
          </div>
        </article>
      ))}
    </div>
  )
}