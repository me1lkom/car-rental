export const office = {
  title: "Офис и парковка VELA",
  address: "Москва, проспект Вернадского, 78",
  hours: "Выдача с 9:00 до 21:00",
  phone: "+7 495 123-45-67",
  lat: 55.6707,
  lon: 37.4791,
}

export const deliveryTimes = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00", "21:00"]
export const deliveryPrice = 1500

export function osmMap(place) {
  const lat = Number(place.lat)
  const lon = Number(place.lon)
  const bbox = [lon - 0.01, lat - 0.007, lon + 0.01, lat + 0.007].join(",")
  return "https://www.openstreetmap.org/export/embed.html?bbox=" + bbox + "&layer=mapnik&marker=" + lat + "," + lon
}

export function inMoscow(point) {
  return point.lat > 55.49 && point.lat < 55.95 && point.lon > 37.3 && point.lon < 37.95
}

export async function findAddress(address) {
  const response = await fetch("https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=ru&q=" + encodeURIComponent(address))
  if (!response.ok) throw new Error("Сеть")
  const data = await response.json()
  if (!data[0]) throw new Error("Не найден")
  return { lat: Number(data[0].lat), lon: Number(data[0].lon), name: data[0].display_name }
}