import mkad from "./mkad.json"

export const office = {
  title: "Офис и парковка VELA",
  address: "Москва, проспект Вернадского, 78",
  hours: "Выдача с 9:00 до 21:00",
  phone: "+7 495 123-45-67",
  lat: 55.6707,
  lon: 37.4791,
}

export const deliveryTimes = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00", "21:00"]

export function osmMap(place) {
  const lat = Number(place.lat)
  const lon = Number(place.lon)
  const bbox = [lon - 0.01, lat - 0.007, lon + 0.01, lat + 0.007].join(",")
  return "https://www.openstreetmap.org/export/embed.html?bbox=" + bbox + "&layer=mapnik&marker=" + lat + "," + lon
}

// Координаты [широта, долгота] из https://github.com/karen07/moscow-geo (AGPL-3.0).
export function inMoscow({ lat, lon }) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false
  let inside = false
  for (let i = 0, j = mkad.length - 1; i < mkad.length; j = i++) {
    const [y, x] = mkad[i]
    const [prevY, prevX] = mkad[j]
    if ((y > lat) !== (prevY > lat) && lon < x + (prevX - x) * (lat - y) / (prevY - y)) {
      inside = !inside
    }
  }
  return inside
}

// Публичный Nominatim — только явный поиск, максимум один запрос в секунду.
const cache = new Map()
let queue = Promise.resolve()
let last = 0

function geocode(method, params) {
  const query = new URLSearchParams({ format: "jsonv2", "accept-language": "ru", ...params })
  const url = "https://nominatim.openstreetmap.org/" + method + "?" + query
  const task = queue.then(async () => {
    if (cache.has(url)) return cache.get(url)
    const delay = last + 1050 - Date.now()
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
    last = Date.now()
    const response = await fetch(url, { signal: AbortSignal.timeout(9000) })
    if (!response.ok) throw new Error("Поиск недоступен")
    const data = await response.json()
    if (cache.size >= 40) cache.delete(cache.keys().next().value)
    cache.set(url, data)
    return data
  })
  queue = task.catch(() => {})
  return task
}

function shortName(item) {
  const a = item.address || {}
  const street = a.road || a.pedestrian || a.square
  return [street, a.house_number].filter(Boolean).join(", ") || item.name || item.display_name
}

export async function findAddress(text) {
  const q = /москва/i.test(text) ? text : "Москва, " + text
  const data = await geocode("search", { q, limit: 5, countrycodes: "ru", addressdetails: 1 })
  if (!data.length) throw new Error("Адрес не найден. Уточните улицу и дом или выберите точку на карте.")
  const points = data.map((item) => ({
    lat: Number(item.lat), lon: Number(item.lon), name: shortName(item), label: item.display_name,
  })).filter(inMoscow)
  if (!points.length) throw new Error("Этот адрес за МКАД. Выберите точку внутри контура.")
  return points
}

export async function pointName(point) {
  const data = await geocode("reverse", { ...point, zoom: 18 })
  return shortName(data)
}
