import { useEffect, useRef, useState } from "react"
import { Header } from "../components/Header"
import { CarCard } from "../components/CarCard"
import { DateFields } from "../components/DateFields"
import { api, formatDate } from "../api"

const sortOptions = [
  ["default", "По умолчанию"],
  ["price-asc", "По цене (сначала дешевле)"],
  ["price-desc", "По цене (сначала дороже)"],
  ["year-desc", "По году (сначала новее)"],
  ["year-asc", "По году (сначала старше)"],
]

function daysBetween(start, end) {
  if (!start || !end) return 0
  const [ys, ms, ds] = start.split("-").map(Number)
  const [ye, me, de] = end.split("-").map(Number)
  return Math.round((Date.UTC(ye, me - 1, de) - Date.UTC(ys, ms - 1, ds)) / 86400000)
}

function dayLabel(count) {
  const last = count % 10
  const lastTwo = count % 100
  if (last === 1 && lastTwo !== 11) return "день"
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return "дня"
  return "дней"
}

function SortMenu({ value, onChange }) {
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const current = sortOptions.find(([id]) => id === value)?.[1] || "По умолчанию"

  useEffect(() => {
    function close(event) {
      if (root.current && !root.current.contains(event.target)) setOpen(false)
    }
    document.addEventListener("mousedown", close)
    return () => document.removeEventListener("mousedown", close)
  }, [])

  return (
    <div className="sort" ref={root}>
      <button type="button" className="sort-btn" onClick={() => setOpen((v) => !v)}>
        <span className="sort-icon">↕</span>
        {current}
      </button>
      {open && (
        <div className="sort-menu">
          {sortOptions.map(([id, label]) => (
            <button
              type="button"
              key={id}
              className={value === id ? "on" : ""}
              onClick={() => { onChange(id); setOpen(false) }}
            >
              <span className="radio" />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function Home() {
  const [cars, setCars] = useState([])
  const [attrs, setAttrs] = useState(null)
  const [filter, setFilter] = useState({ rental_class_id: "", body_type_id: "", brand: "" })
  const [sort, setSort] = useState("default")
  const [dates, setDates] = useState({ start: "", end: "" })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    api("/cars/car-attributes").then(setAttrs).catch(() => setAttrs(null))
  }, [])

  useEffect(() => {
    setLoading(true)
    setError("")
    const query = new URLSearchParams()
    Object.entries(filter).forEach(([key, value]) => {
      if (value) query.set(key, value)
    })
    api(query.toString() ? "/cars?" + query : "/cars")
      .then((data) => {
        setCars(data?.items || [])
        setLoading(false)
      })
      .catch(() => {
        setError("Каталог временно недоступен. Проверьте, что сервер запущен.")
        setCars([])
        setLoading(false)
      })
  }, [filter])

  function change(event) {
    setFilter((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  const sorted = sort === "default" ? cars : [...cars].sort((a, b) => {
    if (sort === "price-desc") return (b.price_per_day || 0) - (a.price_per_day || 0)
    if (sort === "year-desc") return (b.year || 0) - (a.year || 0)
    if (sort === "year-asc") return (a.year || 0) - (b.year || 0)
    return (a.price_per_day || 0) - (b.price_per_day || 0)
  })

  const filtersOn = filter.body_type_id || filter.brand || filter.rental_class_id
  const days = daysBetween(dates.start, dates.end)

  return (
    <>
      <Header />
      <main className="page">
        <section className="hero-pick">
          <img src="/photos/eclass.jpg" alt="" />
          <div className="hero-shade" />
          <div className="hero-copy">
            <h1>Аренда авто<br />в Москве</h1>
            <p>Конкретная машина, не класс.</p>
          </div>
          <form
            className="hero-bar"
            onSubmit={(event) => {
              event.preventDefault()
              document.getElementById("fleet")?.scrollIntoView({ behavior: "smooth" })
            }}
          >
            <div className="hero-city">
              <span>Получение</span>
              <b>Москва</b>
            </div>
            <DateFields start={dates.start} end={dates.end} onChange={setDates} />
            {days >= 2 && <div className="hero-days">{days} {dayLabel(days)}</div>}
            <button className="btn" type="submit">Показать авто</button>
          </form>
        </section>

        <div className="catalog-layout">
          <aside className="filters-side">
            <h3>Фильтры</h3>

            <div className="filter-group">
              <p className="spec">Класс</p>
              <div className="filter-buttons">
                <button
                  type="button"
                  className={!filter.rental_class_id ? "filter-btn on" : "filter-btn"}
                  onClick={() => setFilter(f => ({ ...f, rental_class_id: "" }))}
                >
                  Все
                </button>
                {attrs?.rental_classes?.map((item) => (
                  <button
                    key={item.rental_class_id}
                    type="button"
                    className={filter.rental_class_id == item.rental_class_id ? "filter-btn on" : "filter-btn"}
                    onClick={() => setFilter(f => ({ ...f, rental_class_id: String(item.rental_class_id) }))}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="filter-group">
              <p className="spec">Кузов</p>
              <div className="filter-buttons">
                <button
                  type="button"
                  className={!filter.body_type_id ? "filter-btn on" : "filter-btn"}
                  onClick={() => setFilter(f => ({ ...f, body_type_id: "" }))}
                >
                  Все
                </button>
                {attrs?.body_types?.map((item) => (
                  <button
                    key={item.body_type_id}
                    type="button"
                    className={filter.body_type_id == item.body_type_id ? "filter-btn on" : "filter-btn"}
                    onClick={() => setFilter(f => ({ ...f, body_type_id: String(item.body_type_id) }))}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="filter-group">
              <p className="spec">Марка</p>
              <input
                name="brand"
                value={filter.brand}
                onChange={change}
                placeholder="Например, Toyota"
              />
              <div className="filter-buttons popular">
                {["Toyota", "BMW", "Mercedes", "Kia", "Hyundai"].map((brand) => (
                  <button
                    key={brand}
                    type="button"
                    className={filter.brand === brand ? "filter-btn on" : "filter-btn"}
                    onClick={() => setFilter(f => ({ ...f, brand }))}
                  >
                    {brand}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              className="btn"
              disabled={!filtersOn}
              onClick={() => setFilter({ rental_class_id: "", body_type_id: "", brand: "" })}
            >
              Сбросить фильтры
            </button>
          </aside>

          <div className="catalog-right">
            <div className="tabs-row">
              <p className="spec">{!loading && !error ? "Найдено " + cars.length + " автомобилей" : ""}</p>
              <SortMenu value={sort} onChange={setSort} />
            </div>

            <div className="catalog-main">
              {loading && <article className="panel"><p>Загрузка каталога…</p></article>}
              {error && (
                <article className="panel">
                  <h2>Ошибка сервера</h2>
                  <p className="error">{error}</p>
                </article>
              )}
              {!loading && !error && cars.length === 0 && (
                <article className="panel">
                  <h2>Машин не найдено</h2>
                  <p className="lead">По этому фильтру ничего нет. Сбросьте фильтры или выберите другой класс.</p>
                </article>
              )}
              {!loading && !error && (
                <section id="fleet" className="fleet">
                  {sorted.map((car) => <CarCard key={car.car_id} car={car} />)}
                </section>
              )}
            </div>
          </div>
        </div>
      </main>
    </>
  )
}