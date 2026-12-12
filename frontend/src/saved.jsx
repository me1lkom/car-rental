function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || []
  } catch {
    return []
  }
}

function readObject(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || {}
  } catch {
    return {}
  }
}

function write(key, value) {
  localStorage.setItem(key, JSON.stringify(value))
  window.dispatchEvent(new Event("vela-saved"))
}

function snapshot(car) {
  return {
    car_id: car.car_id,
    brand: car.brand,
    model: car.model,
    year: car.year,
    price_per_day: car.price_per_day,
    image_url: car.image_url,
    body_type_name: car.body_type_name,
    seats: car.seats,
  }
}

export function shrinkImage(file, max = 480) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    const url = URL.createObjectURL(file)
    image.onload = () => {
      const scale = Math.min(1, max / Math.max(image.width, image.height))
      const canvas = document.createElement("canvas")
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL("image/jpeg", 0.72))
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error("bad image"))
    }
    image.src = url
  })
}

export function getProfile() {
  return readObject("vela-profile")
}

export function saveProfile(patch) {
  const next = { ...getProfile(), ...patch }
  write("vela-profile", next)
  return next
}

export function getDocuments() {
  return readObject("vela-documents")
}

export function saveDocument(key, value) {
  write("vela-documents", { ...getDocuments(), [key]: value })
}

export function getFavorites() {
  return read("vela-favorites")
}

export function isFavorite(id) {
  return getFavorites().some((car) => String(car.car_id) === String(id))
}

export function toggleFavorite(car) {
  const list = getFavorites()
  const exists = list.some((item) => String(item.car_id) === String(car.car_id))
  write("vela-favorites", exists
    ? list.filter((item) => String(item.car_id) !== String(car.car_id))
    : [snapshot(car), ...list])
  return !exists
}

export function removeFavorite(id) {
  write("vela-favorites", getFavorites().filter((car) => String(car.car_id) !== String(id)))
}

export function getHistory() {
  return read("vela-history")
}

export function rememberCar(car) {
  if (!car?.car_id) return
  const next = [snapshot(car), ...getHistory().filter((item) => String(item.car_id) !== String(car.car_id))]
  write("vela-history", next.slice(0, 12))
}

export function clearHistory() {
  write("vela-history", [])
}