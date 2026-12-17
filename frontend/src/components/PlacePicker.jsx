import { useEffect, useRef, useState } from "react"
import L from "leaflet"
import "leaflet/dist/leaflet.css"
import mkad from "../mkad.json"
import { deliveryTimes, findAddress, inMoscow, pointName } from "../places"

export default function PlacePicker({ title, value, defaultTime, onSave, onClose }) {
  const dialog = useRef(null)
  const container = useRef(null)
  const map = useRef(null)
  const version = useRef(0)
  const [text, setText] = useState(value?.name || "")
  const [time, setTime] = useState(value?.time || defaultTime)
  const [point, setPoint] = useState(value || null)
  const [options, setOptions] = useState([])
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const [tilesFailed, setTilesFailed] = useState(false)

  useEffect(() => {
    const modal = dialog.current
    modal.showModal()
    const view = L.map(container.current, { minZoom: 9, maxZoom: 19, maxBounds: [[55.3, 36.9], [56.2, 38.3]] })
    map.current = view
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).on("tileerror", () => setTilesFailed(true)).on("tileload", () => setTilesFailed(false)).addTo(view)
    const area = L.polygon(mkad, {
      color: "#505b32", weight: 2, fillOpacity: 0.06, interactive: false,
    }).addTo(view)
    view.fitBounds(area.getBounds(), { padding: [6, 6] })
    view.on("click", ({ latlng }) => choosePoint(latlng.lat, latlng.lng))
    const resize = new ResizeObserver(() => view.invalidateSize())
    resize.observe(container.current)
    return () => {
      version.current++
      resize.disconnect()
      view.remove()
      modal.close()
    }
  }, [])

  useEffect(() => {
    if (!point) return
    const location = [point.lat, point.lon]
    const pin = L.circleMarker(location, {
      radius: 10, color: "#fff", weight: 3, fillColor: "#505b32", fillOpacity: 1, interactive: false,
    }).addTo(map.current)
    map.current.setView(location, Math.max(16, map.current.getZoom()), { animate: false })
    return () => { pin.remove() }
  }, [point])

  function reset() {
    version.current++
    setPoint(null)
    setOptions([])
    setError("")
    setLoading(false)
    return version.current
  }

  async function choosePoint(lat, lon) {
    const request = reset()
    const coords = { lat, lon }
    setText("")
    if (!inMoscow(coords)) {
      setError("Точка за МКАД. Выберите место внутри контура.")
      return
    }
    const position = lat.toFixed(6) + ", " + lon.toFixed(6)
    setPoint({ ...coords, name: "Точка на карте", address: position })
    setLoading(true)
    let name
    try { name = await pointName(coords) } catch { /* Координаты сохранят точное место. */ }
    if (request !== version.current) return
    setLoading(false)
    setText(name || position)
    setPoint({ ...coords, name: name || position, address: name ? name + " (" + position + ")" : position })
  }

  function select(item) {
    setText(item.name)
    setPoint({ ...item, address: item.name + " (" + item.lat.toFixed(6) + ", " + item.lon.toFixed(6) + ")" })
    setOptions([])
  }

  async function search(event) {
    event.preventDefault()
    if (loading || !text.trim()) return
    const request = reset()
    setLoading(true)
    try {
      const results = await findAddress(text.trim())
      if (request !== version.current) return
      if (results.length === 1) select(results[0])
      else setOptions(results)
    } catch (err) {
      if (request === version.current) setError(err.message.startsWith("Адрес") || err.message.includes("МКАД")
        ? err.message : "Поиск недоступен. Выберите точку на карте.")
    } finally {
      if (request === version.current) setLoading(false)
    }
  }

  return (
    <dialog ref={dialog} className="place-picker" aria-label={title} onCancel={onClose}>
      <div className="place-heading">
        <h2>{title}</h2>
        <button type="button" aria-label="Закрыть" onClick={onClose}>×</button>
      </div>
      <p className="spec">Нажмите на карту или найдите адрес в пределах МКАД.</p>
      <form className="place-search" onSubmit={search}>
        <input aria-label="Адрес в Москве" placeholder="Улица и дом" value={text} maxLength={300}
          onChange={(event) => { reset(); setText(event.target.value) }} />
        <button className="btn btn-ghost" disabled={loading || !text.trim()}>Найти</button>
      </form>
      {options.length > 0 && <div className="place-options">
        {options.map((item) => <button key={item.label + item.lat} onClick={() => select(item)}>{item.label}</button>)}
      </div>}
      <div className="place-map" ref={container} />
      {tilesFailed && <p className="field-error">Карта загрузилась не полностью. Можно воспользоваться поиском.</p>}
      <p className={error ? "field-error" : "spec"} aria-live="polite">
        {error || (loading ? "Ищем адрес…" : point?.address || "Выберите место")}
      </p>
      <div className="place-actions">
        <label>Время по Москве
          <select value={time} onChange={(event) => setTime(event.target.value)}>
            {deliveryTimes.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <button className="btn" disabled={!point || loading} onClick={() => onSave({ ...point, time })}>
          Подтвердить место
        </button>
      </div>
    </dialog>
  )
}
