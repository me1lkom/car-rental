import { useEffect, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import toast from "react-hot-toast"
import { Header } from "../components/Header"
import { PageState } from "../components/PageState"
import { api, carImage, carName, clearUser, formatDate, formatPrice, rentalStatus, saveUser, translateError } from "../api"
import { clearHistory, getDocuments, getHistory, saveDocument, shrinkImage } from "../saved"

const menu = [
  ["profile", "Мой профиль"],
  ["documents", "Проверка документов"],
  ["orders", "Заявки"],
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
  const [orders, setOrders] = useState([])
  const [tab, setTab] = useState("profile")
  const [status, setStatus] = useState("all")
  const [ordersError, setOrdersError] = useState("")
  const [loading, setLoading] = useState(true)
  const [favorites, setFavorites] = useState([])
  const [history, setHistory] = useState([])
  const [documents, setDocuments] = useState({})
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState({ name: "", surname: "", phone: "" })
  const [paying, setPaying] = useState(0)

  function loadSaved() {
    setHistory(getHistory())
    setDocuments(getDocuments())
  }

  function applyProfile(profile) {
    saveUser(profile)
    setUser(profile)
    setDraft({ name: profile.name || "", surname: profile.surname || "", phone: profile.phone || "" })
    setFavorites(profile.favorite_cars || [])
  }

  useEffect(() => {
    api("/auth/me")
      .then(applyProfile)
      .catch(() => navigate("/login"))
      .finally(() => setLoading(false))
    api("/rentals/my")
      .then((data) => setOrders(Array.isArray(data) ? data : data?.items || []))
      .catch(() => setOrdersError("Не удалось загрузить заявки"))
    loadSaved()
    window.addEventListener("vela-saved", loadSaved)
    return () => window.removeEventListener("vela-saved", loadSaved)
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
      const payment = await api("/payments", "POST", { rental_id: rentalId })
      if (payment?.status === "succeeded") {
        toast.success("Оплата уже прошла")
        setPaying(0)
        return
      }
      if (!payment?.confirmation_url) throw new Error(payment?.status === "canceled" ? "Платёж отменён" : "Ссылка на оплату не пришла. Запущен ли сервис оплаты?")
      window.location.href = payment.confirmation_url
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

  async function dropFavorite(carId) {
    try {
      await api("/cars/favorite", "POST", { car_id: carId })
      setFavorites((list) => list.filter((car) => String(car.car_id) !== String(carId)))
    } catch (error) {
      toast.error(translateError(error.message))
    }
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
  const visibleOrders = status === "all" ? orders : orders.filter((order) => order.status_code === status)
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
                  <div className="status-filters">
                    {statuses.map(([code, label]) => (
                      <button key={code} type="button" className={status === code ? "on" : ""} onClick={() => setStatus(code)}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {!ordersError && visibleOrders.length === 0 && (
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
                          {order.status_code === "pending_payment" && holdExpired(order) && (
                            <p className="spec">15 минут прошли, машина снова свободна. Заявка в списке останется, пока сервер её не отменит.</p>
                          )}
                          {(order.can_review || order.status_code === "completed") && !order.review && (
                            <ReviewBox rentalId={order.rental_id} />
                          )}
                          {order.review && <p className="field-ok">Отзыв отправлен</p>}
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
                </>
              )}

              {tab === "favorites" && (
                <>
                  <p className="account-kicker">Сохранённое</p>
                  <h1>Избранное</h1>
                  {favorites.length === 0 ? (
                    <div className="empty-center">
                      <h2>Пока ничего не сохранено</h2>
                      <p className="lead">Нажмите «В избранное» на странице машины или сердечко в каталоге.</p>
                      <Link className="btn" to="/">В каталог</Link>
                    </div>
                  ) : (
                    <SavedCars items={favorites} onRemove={dropFavorite} />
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

function ReviewBox({ rentalId }) {
  const [score, setScore] = useState(5)
  const [text, setText] = useState("")
  const [sent, setSent] = useState(false)

  async function send(event) {
    event.preventDefault()
    if (Array.from(text.trim()).length < 10) {
      toast.error("Напишите хотя бы 10 символов")
      return
    }
    try {
      await api("/reviews", "POST", { rental_id: rentalId, rating: score, comment: text.trim() })
      setSent(true)
      toast.success("Отзыв отправлен на модерацию")
    } catch (error) {
      toast.error(translateError(error.message))
    }
  }

  if (sent) return <p className="field-ok">Отзыв отправлен. На карточке он появится после публикации.</p>
  return (
    <form className="review-form" onSubmit={send}>
      <p className="spec">Оставить отзыв</p>
      <div className="score-pick">
        {[1, 2, 3, 4, 5].map((value) => (
          <button type="button" key={value} className={value <= score ? "on" : ""} onClick={() => setScore(value)}>★</button>
        ))}
      </div>
      <textarea value={text} onChange={(event) => setText(event.target.value)} placeholder="Как прошла аренда" />
      <button className="btn" type="submit">Отправить</button>
    </form>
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

function SavedCars({ items, onRemove }) {
  return (
    <div className="saved-list">
      {items.map((car) => (
        <article key={car.car_id} className="saved-row">
          <img src={carImage(car)} alt={carName(car)} />
          <div>
            <h3>{carName(car)}</h3>
            <p className="spec">{[car.year, car.license_plate, car.body_type_name].filter(Boolean).join(" · ")}</p>
            {car.price_per_day ? <b>{formatPrice(car.price_per_day)} / сутки</b> : null}
          </div>
          <div className="saved-actions">
            <Link className="btn" to={"/cars/" + car.car_id}>Открыть</Link>
            {onRemove && <button type="button" className="btn btn-ghost" onClick={() => onRemove(car.car_id)}>Убрать</button>}
          </div>
        </article>
      ))}
    </div>
  )
}