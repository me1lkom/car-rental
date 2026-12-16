const API = "/api"
let refreshInFlight = null

function isAuthPath(path) {
  return path === "/auth/login" || path === "/auth/registration" || path === "/auth/refresh" || path === "/auth/logout"
}

async function request(path, method, body) {
  const response = await fetch(API + path, {
    method,
    credentials: "include",
    ...(body === undefined
      ? {}
      : body instanceof FormData ? { body }
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  })
  if (response.status === 204) return { response, payload: null }
  const text = await response.text()
  let payload = null
  try { payload = text ? JSON.parse(text) : null } catch { payload = null }
  return { response, payload }
}

function refreshOnce() {
  if (!refreshInFlight) {
    refreshInFlight = request("/auth/refresh", "POST")
      .then(({ response }) => {
        if (!response.ok) throw new Error("Сессия истекла")
      })
      .finally(() => { refreshInFlight = null })
  }
  return refreshInFlight
}

export async function api(path, method = "GET", body, canRefresh = true) {
  const { response, payload } = await request(path, method, body)
  if (response.status === 401 && canRefresh && !isAuthPath(path)) {
    try {
      await refreshOnce()
    } catch {
      clearUser()
      const error = new Error("Сессия истекла")
      error.status = 401
      throw error
    }
    return api(path, method, body, false)
  }
  if (!response.ok) {
    const error = new Error(payload?.error || "Ошибка запроса")
    error.status = response.status
    error.details = payload?.details
    throw error
  }
  return payload
}

export function carName(car) {
  return [car?.brand, car?.model].filter(Boolean).join(" ")
}

export function carImage(car) {
  const url = car?.image_url || ""
  if (!url || url.includes("example.com")) return "/car-placeholder.svg"
  return url
}

export function statusLabel(status) {
  if (status === "available") return "Свободна"
  if (status === "unavailable") return "Занята"
  if (status === "maintenance") return "На обслуживании"
  return status || "Статус не указан"
}

export function rentalStatus(rental) {
  if (rental?.status_code === "pending_payment" && holdExpired(rental)) return "Время оплаты вышло"
  return rental?.status_name || rental?.status_code || "Заявка"
}

export function holdExpired(rental) {
  if (!rental?.hold_expires_at) return false
  return new Date(rental.hold_expires_at).getTime() <= Date.now()
}

export function canPay(rental) {
  const code = rental?.status_code
  return (code === "pending_payment" || code === "payment_in_progress") && !holdExpired(rental)
}

export function formatPrice(value) {
  return new Intl.NumberFormat("ru-RU").format(value || 0) + " ₽"
}

export function formatDate(value) {
  if (!value) return ""
  const [year, month, day] = String(value).slice(0, 10).split("-")
  return day && month && year ? `${day}.${month}.${year}` : value
}

export function daysBetween(start, end) {
  return Math.round((new Date(end) - new Date(start)) / 86400000) + 1
}

export function readUser() {
  return JSON.parse(localStorage.getItem("vela-user") || "null")
}

export function saveUser(user) {
  localStorage.setItem("vela-user", JSON.stringify(user))
  window.dispatchEvent(new Event("vela-user"))
}

export function clearUser() {
  localStorage.removeItem("vela-user")
  window.dispatchEvent(new Event("vela-user"))
}

export function canManage(user) {
  return user?.role === "manager" || user?.role === "admin"
}

const ERROR_MAP = {
  "Car photo limit exceeded": "В галерее может быть до 10 фотографий. Проверьте свободные места.",
  "Photo list changed or incomplete": "Галерея изменилась. Проверьте новый порядок.",
  "Photo not found": "Фотография уже удалена.",
  "Invalid photo type": "Выберите файл JPEG, PNG или WebP.",
  "Invalid, animated or oversized image": "Проверьте файл. Нужен снимок без анимации до 32 мегапикселей.",
  "Photo storage unavailable": "Хранилище фотографий недоступно. Попробуйте позже.",
  "Photo processing busy": "Сервер обрабатывает другие фотографии. Повторите через несколько секунд.",
  "Multipart limit exceeded": "До 10 фотографий по 10 МБ каждая.",
  "File too large": "Размер фотографии превышает 10 МБ.",
  "Extra not found": "Услуга больше недоступна. Проверьте выбор",
  "Payment service timeout": "Сервис оплаты не ответил вовремя. Повторите попытку",
  "Payment requires manual review": "Для проверки оплаты свяжитесь с менеджером",
  "Invalid payment response": "Не удалось получить ответ сервиса оплаты",
  "Delivery address and time are required": "Укажите адрес и время получения",
  "Return address and time are required": "Укажите адрес и время возврата",
  "Selected start date before now": "Дата начала не может быть в прошлом",
  "Selected dates are unavailable": "Эти даты уже заняты",
  "Car unavailable": "Машина сейчас недоступна",
  "Car not found": "Машина не найдена",
  "Rental not found": "Заявка не найдена",
  "Payment service unavailable": "Сервис оплаты не запущен",
  "Payment service invalid response": "Сервис оплаты ответил с ошибкой",
  "Payment unavailable": "Оплата сейчас недоступна",
  "Payment not found": "Платёж не найден",
  "Invalid payment data": "Не удалось начать оплату",
}

export function translateError(message) {
  return ERROR_MAP[message] || message
}