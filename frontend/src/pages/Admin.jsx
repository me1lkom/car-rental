import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import toast from "react-hot-toast"
import { Header } from "../components/Header"
import { api, canManage, carImage, carName, formatDate, formatPrice, rentalStatus, statusLabel, translateError } from "../api"

const emptyCar = {
  license_plate: "", brand: "", model: "", year: 2024, image_url: "", description: "",
  price_per_day: 5000, status: "available", body_type_id: "", drive_type_id: "",
  rental_class_id: "", transmission_id: "", fuel_type_id: "", seats: 5, doors: 4,
}

const emptyExtra = { code: "", name: "", price: 1000, pricing_type: "fixed" }
const emptyUser = { name: "", surname: "", email: "", phone: "", password: "" }

const reviewReasons = [
  ["insults", "Оскорбления"],
  ["personal_data", "Личные данные"],
  ["spam", "Спам"],
  ["advertising", "Реклама"],
  ["off_topic", "Не по теме"],
  ["inappropriate", "Неуместный текст"],
  ["moderation_error", "Ошибка модерации"],
]

const reviewStatuses = [
  ["pending", "На модерации"],
  ["published", "Опубликован"],
  ["rejected", "Отклонён"],
  ["hidden", "Скрыт"],
  ["", "Все"],
]

function listOf(data) {
  if (Array.isArray(data)) return data
  return data?.items || data?.users || data?.rentals || []
}

function fail(error) {
  toast.error(translateError(error.message || "Ошибка запроса"))
}

export function Admin() {
  const navigate = useNavigate()
  const [user, setUser] = useState(null)
  const [cars, setCars] = useState([])
  const [rentals, setRentals] = useState([])
  const [users, setUsers] = useState([])
  const [reviews, setReviews] = useState([])
  const [extras, setExtras] = useState([])
  const [attrs, setAttrs] = useState(null)
  const [form, setForm] = useState(emptyCar)
  const [extraForm, setExtraForm] = useState(emptyExtra)
  const [userForm, setUserForm] = useState(emptyUser)
  const [tab, setTab] = useState("cars")
  const [editing, setEditing] = useState(null)
  const [showDeleted, setShowDeleted] = useState(false)
  const [reviewStatus, setReviewStatus] = useState("pending")
  const [decision, setDecision] = useState({})
  const [gallery, setGallery] = useState([])
  const [photoCar, setPhotoCar] = useState(null)
  const [rentalDraft, setRentalDraft] = useState({})

  function loadCars(deleted = showDeleted) {
    const path = user?.role === "admin"
      ? "/cars/admin?limit=100&deleted=" + (deleted ? "true" : "false")
      : "/cars?limit=100"
    api(path).then((data) => setCars(listOf(data))).catch(fail)
  }

  function loadRentals() {
    api("/rentals?limit=100").then((data) => setRentals(listOf(data))).catch(() => setRentals([]))
  }

  function loadUsers() {
    if (user?.role !== "admin") return
    api("/users?limit=100").then((data) => setUsers(listOf(data))).catch(() => setUsers([]))
  }

  function loadReviews(status = reviewStatus) {
    const query = status ? "?status=" + status + "&limit=50" : "?limit=50"
    api("/reviews" + query).then((data) => setReviews(listOf(data))).catch(fail)
  }

  function loadExtras() {
    api("/extras").then((data) => setExtras(Array.isArray(data) ? data : listOf(data))).catch(() => setExtras([]))
  }

  function load() {
    loadCars()
    loadRentals()
    loadUsers()
    loadReviews()
    loadExtras()
  }

  useEffect(() => {
    api("/auth/me")
      .then((profile) => {
        if (!canManage(profile)) {
          toast.error("Недостаточно прав")
          navigate("/")
          return
        }
        setUser(profile)
      })
      .catch(() => navigate("/login"))
    api("/cars/car-attributes").then(setAttrs).catch(() => setAttrs(null))
  }, [])

  useEffect(() => {
    if (user) load()
  }, [user])

  function update(event) {
    const { name, value } = event.target
    const numeric = ["year", "price_per_day", "seats", "doors", "body_type_id", "drive_type_id", "rental_class_id", "transmission_id", "fuel_type_id"]
    setForm((current) => ({ ...current, [name]: numeric.includes(name) ? Number(value) : value }))
  }

  function carBody() {
    const body = {
      license_plate: form.license_plate,
      brand: form.brand,
      model: form.model,
      year: Number(form.year),
      body_type_id: Number(form.body_type_id),
      drive_type_id: Number(form.drive_type_id),
      rental_class_id: Number(form.rental_class_id),
      transmission_id: Number(form.transmission_id),
      fuel_type_id: Number(form.fuel_type_id),
      seats: Number(form.seats),
      doors: Number(form.doors),
      price_per_day: Number(form.price_per_day),
      status: form.status || "available",
    }
    if (form.description) body.description = form.description
    if (form.image_url) body.image_url = form.image_url
    return body
  }

  async function saveCar(event) {
    event.preventDefault()
    try {
      if (editing) {
        await api("/cars/" + editing, "PATCH", carBody())
        toast.success("Машина обновлена")
        setEditing(null)
      } else {
        await api("/cars", "POST", carBody())
        toast.success("Машина добавлена")
      }
      setForm(emptyCar)
      loadCars()
    } catch (error) {
      fail(error)
    }
  }

  function editCar(car) {
    setEditing(car.car_id)
    setForm({
      license_plate: car.license_plate || "",
      brand: car.brand || "",
      model: car.model || "",
      year: car.year || 2024,
      image_url: car.image_url && !String(car.image_url).includes("example.com") ? car.image_url : "",
      description: car.description || "",
      price_per_day: car.price_per_day || 5000,
      status: car.status || "available",
      body_type_id: car.body_type_id || "",
      drive_type_id: car.drive_type_id || "",
      rental_class_id: car.rental_class_id || "",
      transmission_id: car.transmission_id || "",
      fuel_type_id: car.fuel_type_id || "",
      seats: car.seats || 5,
      doors: car.doors || 4,
    })
    setTab("cars")
  }

  async function setCarStatus(car, status) {
    try {
      await api("/cars/" + car.car_id, "PATCH", { status })
      toast.success(statusLabel(status))
      loadCars()
    } catch (error) {
      fail(error)
    }
  }

  async function removeCar(car) {
    const reason = window.prompt("Почему убрать машину из каталога? Причина обязательна.")
    if (!reason || !reason.trim()) return
    try {
      await api("/cars/" + car.car_id, "DELETE", { reason: reason.trim() })
      toast.success("Машина скрыта")
      loadCars()
    } catch (error) {
      fail(error)
    }
  }

  async function restoreCar(car) {
    try {
      await api("/cars/" + car.car_id + "/restore", "PATCH")
      toast.success("Машина возвращена")
      loadCars()
    } catch (error) {
      fail(error)
    }
  }

  async function openPhotos(car) {
    setPhotoCar(car.car_id)
    try {
      const data = await api("/cars/" + car.car_id)
      setGallery(data?.photos || [])
    } catch (error) {
      setGallery([])
      fail(error)
    }
  }

  async function uploadPhotos(event) {
    const files = Array.from(event.target.files || [])
    event.target.value = ""
    if (!photoCar || !files.length) return
    const body = new FormData()
    files.forEach((file) => body.append("photos", file))
    try {
      let response = await fetch("/api/cars/" + photoCar + "/photos", { method: "POST", credentials: "include", body })
      if (response.status === 401) {
        await api("/auth/refresh", "POST")
        const again = new FormData()
        files.forEach((file) => again.append("photos", file))
        response = await fetch("/api/cars/" + photoCar + "/photos", { method: "POST", credentials: "include", body: again })
      }
      const payload = await response.json().catch(() => null)
      if (!response.ok) throw new Error(payload?.error || "Не удалось загрузить фото")
      setGallery(payload?.photos || [])
      toast.success("Фото загружены")
      loadCars()
    } catch (error) {
      fail(error)
    }
  }

  async function photoAct(photoId, action) {
    try {
      const payload = action === "primary"
        ? await api("/cars/" + photoCar + "/photos/" + photoId + "/primary", "PATCH")
        : await api("/cars/" + photoCar + "/photos/" + photoId, "DELETE")
      setGallery(payload?.photos || [])
      loadCars()
    } catch (error) {
      fail(error)
    }
  }

  async function act(path, okText, method = "PATCH") {
    try {
      await api(path, method)
      if (okText) toast.success(okText)
      loadRentals()
      loadUsers()
    } catch (error) {
      fail(error)
    }
  }

  async function saveRental(rental) {
    const draft = rentalDraft[rental.rental_id] || {}
    const body = {}
    if (draft.start_date) body.start_date = draft.start_date
    if (draft.end_date) body.end_date = draft.end_date
    if (draft.car_id) body.car_id = Number(draft.car_id)
    if (!Object.keys(body).length) return
    const path = user.role === "admin" ? "/admin" : "/manager"
    try {
      await api("/rentals/" + rental.rental_id + path, "PATCH", body)
      toast.success("Заявка обновлена")
      loadRentals()
    } catch (error) {
      fail(error)
    }
  }

  async function moderate(review, operation) {
    const note = decision[review.review_id] || { reason_code: "off_topic", reason: "" }
    const body = { version: review.version }
    if (operation === "reject" || operation === "hide") {
      if (!note.reason || !note.reason.trim()) {
        toast.error("Напишите причину")
        return
      }
      body.reason_code = note.reason_code || "off_topic"
      body.reason = note.reason.trim()
    }
    try {
      await api("/reviews/" + review.review_id + "/" + operation, "PATCH", body)
      toast.success("Отзыв обновлён")
      loadReviews()
    } catch (error) {
      fail(error)
    }
  }

  async function saveExtra(event) {
    event.preventDefault()
    try {
      await api("/extras", "POST", {
        code: extraForm.code.trim(),
        name: extraForm.name.trim(),
        price: Number(extraForm.price),
        pricing_type: extraForm.pricing_type,
      })
      setExtraForm(emptyExtra)
      toast.success("Допуслуга добавлена")
      loadExtras()
    } catch (error) {
      fail(error)
    }
  }

  async function patchExtra(item, patch) {
    try {
      await api("/extras/" + item.extra_id, "PATCH", patch)
      toast.success("Допуслуга обновлена")
      loadExtras()
    } catch (error) {
      fail(error)
    }
  }

  async function createPerson(event) {
    event.preventDefault()
    try {
      await api("/users", "POST", userForm)
      setUserForm(emptyUser)
      toast.success("Пользователь создан")
      loadUsers()
    } catch (error) {
      fail(error)
    }
  }

  if (!user) return <><Header /><main className="page"><p>Загрузка…</p></main></>

  const tabs = [
    ["cars", "Машины"],
    ["rentals", "Заявки"],
    ["reviews", "Отзывы"],
    ["extras", "Допуслуги"],
  ]
  if (user.role === "admin") tabs.push(["users", "Пользователи"])

  return (
    <>
      <Header />
      <main className="page cabinet">
        <aside className="panel side">
          <h2>{user.role === "admin" ? "Админ" : "Менеджер"}</h2>
          <nav>
            {tabs.map(([id, label]) => (
              <button key={id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{label}</button>
            ))}
          </nav>
        </aside>

        {tab === "cars" && (
          <section>
            <h1>Машины</h1>
            {user.role === "admin" && (
              <div className="admin-toolbar">
                <button className="btn btn-ghost" type="button" onClick={() => { const next = !showDeleted; setShowDeleted(next); loadCars(next) }}>
                  {showDeleted ? "Показать рабочие" : "Показать удалённые"}
                </button>
              </div>
            )}
            <form className="panel" onSubmit={saveCar}>
              <h2>{editing ? "Редактировать машину" : "Добавить машину"}</h2>
              <div className="two">
                <label>Марка<input name="brand" value={form.brand} onChange={update} required /></label>
                <label>Модель<input name="model" value={form.model} onChange={update} required /></label>
              </div>
              <div className="two">
                <label>Номер<input name="license_plate" value={form.license_plate} onChange={update} required /></label>
                <label>Год<input name="year" type="number" value={form.year} onChange={update} required /></label>
              </div>
              <div className="two">
                <label>Цена<input name="price_per_day" type="number" value={form.price_per_day} onChange={update} required /></label>
                <label>Статус
                  <select name="status" value={form.status} onChange={update}>
                    <option value="available">Свободна</option>
                    <option value="unavailable">Занята</option>
                    <option value="maintenance">На обслуживании</option>
                  </select>
                </label>
              </div>
              <div className="two">
                <label>Мест<input name="seats" type="number" min="2" max="9" value={form.seats} onChange={update} required /></label>
                <label>Дверей<input name="doors" type="number" min="2" max="6" value={form.doors} onChange={update} required /></label>
              </div>
              <div className="two">
                <label>Кузов<select name="body_type_id" value={form.body_type_id} onChange={update} required><option value="">Выберите</option>{attrs?.body_types?.map((item) => <option key={item.body_type_id} value={item.body_type_id}>{item.name}</option>)}</select></label>
                <label>Привод<select name="drive_type_id" value={form.drive_type_id} onChange={update} required><option value="">Выберите</option>{attrs?.drive_types?.map((item) => <option key={item.drive_type_id} value={item.drive_type_id}>{item.name}</option>)}</select></label>
              </div>
              <div className="two">
                <label>Класс<select name="rental_class_id" value={form.rental_class_id} onChange={update} required><option value="">Выберите</option>{attrs?.rental_classes?.map((item) => <option key={item.rental_class_id} value={item.rental_class_id}>{item.name}</option>)}</select></label>
                <label>Коробка<select name="transmission_id" value={form.transmission_id} onChange={update} required><option value="">Выберите</option>{attrs?.transmissions?.map((item) => <option key={item.transmission_id} value={item.transmission_id}>{item.name}</option>)}</select></label>
              </div>
              <label>Топливо<select name="fuel_type_id" value={form.fuel_type_id} onChange={update} required><option value="">Выберите</option>{attrs?.fuel_types?.map((item) => <option key={item.fuel_type_id} value={item.fuel_type_id}>{item.name}</option>)}</select></label>
              <label>Описание<input name="description" value={form.description} onChange={update} /></label>
              <div className="hero-actions">
                <button className="btn">{editing ? "Сохранить" : "Добавить"}</button>
                {editing && <button type="button" className="btn btn-ghost" onClick={() => { setEditing(null); setForm(emptyCar) }}>Отмена</button>}
              </div>
            </form>
            {cars.length === 0 && <p className="spec">В этом списке машин нет.</p>}
            <div className="admin-grid">
              {cars.map((car) => (
                <article key={car.car_id} className="panel admin-car">
                  <img src={carImage(car)} alt={carName(car)} />
                  <div>
                    <h3>{carName(car)}</h3>
                    <p className="spec">{car.license_plate} · {car.year} · {car.rental_class_name}</p>
                    <p>{formatPrice(car.price_per_day)} / сутки · {statusLabel(car.status)}</p>
                    <div className="hero-actions">
                      <button className="btn btn-ghost" type="button" onClick={() => editCar(car)}>Изменить</button>
                      <button className="btn btn-ghost" type="button" onClick={() => openPhotos(car)}>Фото</button>
                      <button className="btn btn-ghost" type="button" onClick={() => setCarStatus(car, "available")}>Свободна</button>
                      <button className="btn btn-ghost" type="button" onClick={() => setCarStatus(car, "unavailable")}>Занята</button>
                      <button className="btn btn-ghost" type="button" onClick={() => setCarStatus(car, "maintenance")}>Сервис</button>
                      {user.role === "admin" && !car.deleted_at && <button className="btn btn-ghost" type="button" onClick={() => removeCar(car)}>Убрать</button>}
                      {user.role === "admin" && car.deleted_at && <button className="btn" type="button" onClick={() => restoreCar(car)}>Вернуть</button>}
                    </div>
                    {photoCar === car.car_id && (
                      <div>
                        <label className="btn btn-ghost">Загрузить фото<input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={uploadPhotos} /></label>
                        <div className="saved-list">
                          {gallery.map((photo) => (
                            <article key={photo.id} className="saved-row">
                              <img src={photo.url} alt="" />
                              <div>
                                <p className="spec">{photo.is_primary ? "Главное" : "Дополнительное"}</p>
                                <div className="hero-actions">
                                  {!photo.is_primary && <button className="btn btn-ghost" type="button" onClick={() => photoAct(photo.id, "primary")}>Сделать главным</button>}
                                  <button className="btn btn-ghost" type="button" onClick={() => photoAct(photo.id, "remove")}>Удалить</button>
                                </div>
                              </div>
                            </article>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {tab === "rentals" && (
          <section>
            <h1>Заявки</h1>
            {rentals.length === 0 && <p className="spec">Заявок пока нет.</p>}
            <div className="list">
              {rentals.map((rental) => {
                const code = rental.status_code
                const draft = rentalDraft[rental.rental_id] || {}
                return (
                  <article key={rental.rental_id} className="panel">
                    <p className="tag">заявка-{rental.rental_id}</p>
                    <h3>{carName(rental.car)} · {[rental.user?.name, rental.user?.surname].filter(Boolean).join(" ")}</h3>
                    <p>{formatDate(rental.start_date)} — {formatDate(rental.end_date)} · {formatPrice(rental.total_price)}</p>
                    <p className="spec">{rentalStatus(rental)}{rental.user?.phone ? " · " + rental.user.phone : ""}{rental.user?.email ? " · " + rental.user.email : ""}</p>
                    {rental.delivery_address && <p className="spec">Получение: {rental.delivery_address}{rental.delivery_time ? ", " + String(rental.delivery_time).slice(0, 5) : ""}</p>}
                    {rental.return_address && <p className="spec">Возврат: {rental.return_address}{rental.return_time ? ", " + String(rental.return_time).slice(0, 5) : ""}</p>}
                    <div className="hero-actions">
                      {code === "pending" && <button className="btn" onClick={() => act("/rentals/" + rental.rental_id + "/confirm", "Подтверждена")}>Подтвердить</button>}
                      {(code === "pending" || code === "confirmed") && <button className="btn btn-ghost" onClick={() => act("/rentals/" + rental.rental_id + "/reject", "Отклонена")}>Отклонить</button>}
                      {code === "confirmed" && <button className="btn btn-ghost" onClick={() => act("/rentals/" + rental.rental_id + "/activate", "Начата")}>Начать</button>}
                      {code === "active" && <button className="btn btn-ghost" onClick={() => act("/rentals/" + rental.rental_id + "/complete", "Завершена")}>Завершить</button>}
                      {["pending_payment", "pending", "confirmed", "active"].includes(code) && <button className="btn btn-ghost" onClick={() => act("/rentals/" + rental.rental_id + "/cancel", "Отменена")}>Отменить</button>}
                    </div>
                    <div className="two">
                      <label>Начало<input type="date" value={draft.start_date || String(rental.start_date || "").slice(0, 10)} onChange={(event) => setRentalDraft((current) => ({ ...current, [rental.rental_id]: { ...draft, start_date: event.target.value } }))} /></label>
                      <label>Конец<input type="date" value={draft.end_date || String(rental.end_date || "").slice(0, 10)} onChange={(event) => setRentalDraft((current) => ({ ...current, [rental.rental_id]: { ...draft, end_date: event.target.value } }))} /></label>
                    </div>
                    <button className="btn btn-ghost" type="button" onClick={() => saveRental(rental)}>Сохранить даты</button>
                  </article>
                )
              })}
            </div>
          </section>
        )}

        {tab === "reviews" && (
          <section>
            <h1>Отзывы</h1>
            <div className="status-filters">
              {reviewStatuses.map(([code, label]) => (
                <button key={code || "all"} type="button" className={reviewStatus === code ? "on" : ""} onClick={() => { setReviewStatus(code); loadReviews(code) }}>{label}</button>
              ))}
            </div>
            {reviews.length === 0 && <p className="spec">В этом статусе отзывов нет.</p>}
            <div className="list">
              {reviews.map((review) => {
                const note = decision[review.review_id] || { reason_code: "off_topic", reason: "" }
                return (
                  <article key={review.review_id} className="panel">
                    <p className="tag">{review.status} · {review.rating} / 5 · версия {review.version}</p>
                    <h3>{review.author?.name || "Клиент"} · {carName(review.car)} · заявка-{review.rental?.rental_id}</h3>
                    <p>{review.comment}</p>
                    {review.reason && <p className="spec">Причина: {review.reason}</p>}
                    {(review.status === "pending" || review.status === "published") && (
                      <>
                        <div className="two">
                          <label>Код причины
                            <select value={note.reason_code} onChange={(event) => setDecision((current) => ({ ...current, [review.review_id]: { ...note, reason_code: event.target.value } }))}>
                              {reviewReasons.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                            </select>
                          </label>
                          <label>Текст причины
                            <input value={note.reason} onChange={(event) => setDecision((current) => ({ ...current, [review.review_id]: { ...note, reason: event.target.value } }))} />
                          </label>
                        </div>
                        <div className="hero-actions">
                          {review.status === "pending" && <button className="btn" type="button" onClick={() => moderate(review, "publish")}>Опубликовать</button>}
                          {review.status === "pending" && <button className="btn btn-ghost" type="button" onClick={() => moderate(review, "reject")}>Отклонить</button>}
                          {review.status === "published" && <button className="btn btn-ghost" type="button" onClick={() => moderate(review, "hide")}>Скрыть</button>}
                        </div>
                      </>
                    )}
                    {user.role === "admin" && review.status === "hidden" && (
                      <button className="btn" type="button" onClick={() => moderate(review, "restore")}>Вернуть в каталог</button>
                    )}
                  </article>
                )
              })}
            </div>
          </section>
        )}

        {tab === "extras" && (
          <section>
            <h1>Допуслуги</h1>
            <form className="panel" onSubmit={saveExtra}>
              <h2>Новая допуслуга</h2>
              <div className="two">
                <label>Код<input value={extraForm.code} onChange={(event) => setExtraForm({ ...extraForm, code: event.target.value })} required /></label>
                <label>Название<input value={extraForm.name} onChange={(event) => setExtraForm({ ...extraForm, name: event.target.value })} required /></label>
              </div>
              <div className="two">
                <label>Цена<input type="number" min="1" value={extraForm.price} onChange={(event) => setExtraForm({ ...extraForm, price: event.target.value })} required /></label>
                <label>Тип
                  <select value={extraForm.pricing_type} onChange={(event) => setExtraForm({ ...extraForm, pricing_type: event.target.value })}>
                    <option value="fixed">Фиксированная</option>
                    <option value="per_day">За сутки</option>
                  </select>
                </label>
              </div>
              <button className="btn">Добавить</button>
            </form>
            <div className="list">
              {extras.map((item) => (
                <article key={item.extra_id} className="panel">
                  <h3>{item.name}</h3>
                  <p className="spec">{item.code} · {formatPrice(item.price)}{item.pricing_type === "per_day" ? " / сутки" : ""}</p>
                  <ExtraEditor item={item} onSave={patchExtra} />
                </article>
              ))}
            </div>
          </section>
        )}

        {tab === "users" && user.role === "admin" && (
          <section>
            <h1>Пользователи</h1>
            <form className="panel" onSubmit={createPerson}>
              <h2>Новый пользователь</h2>
              <div className="two">
                <label>Имя<input value={userForm.name} onChange={(event) => setUserForm({ ...userForm, name: event.target.value })} required /></label>
                <label>Фамилия<input value={userForm.surname} onChange={(event) => setUserForm({ ...userForm, surname: event.target.value })} required /></label>
              </div>
              <div className="two">
                <label>Почта<input type="email" value={userForm.email} onChange={(event) => setUserForm({ ...userForm, email: event.target.value })} required /></label>
                <label>Телефон<input value={userForm.phone} onChange={(event) => setUserForm({ ...userForm, phone: event.target.value })} required /></label>
              </div>
              <label>Пароль<input type="text" minLength="8" value={userForm.password} onChange={(event) => setUserForm({ ...userForm, password: event.target.value })} required /></label>
              <button className="btn">Создать</button>
            </form>
            {users.length === 0 && <p className="spec">Пользователей пока нет.</p>}
            <div className="list">
              {users.map((person) => (
                <article key={person.user_id} className="panel">
                  <h3>{person.name} {person.surname}</h3>
                  <p className="spec">{person.email} · {person.phone || "телефон не указан"} · {person.role}</p>
                  <div className="hero-actions">
                    {person.blocked_at
                      ? <button className="btn" onClick={() => act("/users/" + person.user_id + "/unblock", "Разблокирован")}>Разблокировать</button>
                      : <button className="btn btn-ghost" onClick={() => act("/users/" + person.user_id + "/block", "Заблокирован")}>Заблокировать</button>}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
    </>
  )
}

function ExtraEditor({ item, onSave }) {
  const [name, setName] = useState(item.name || "")
  const [price, setPrice] = useState(item.price || 0)
  const [pricingType, setPricingType] = useState(item.pricing_type || "fixed")
  return (
    <div className="two">
      <label>Название<input value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>Цена<input type="number" min="1" value={price} onChange={(event) => setPrice(event.target.value)} /></label>
      <label>Тип
        <select value={pricingType} onChange={(event) => setPricingType(event.target.value)}>
          <option value="fixed">Фиксированная</option>
          <option value="per_day">За сутки</option>
        </select>
      </label>
      <button className="btn btn-ghost" type="button" onClick={() => onSave(item, { name, price: Number(price), pricing_type: pricingType })}>Сохранить</button>
    </div>
  )
}