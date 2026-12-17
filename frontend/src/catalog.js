import { api } from "./api"

// Сортировка в каталоге выполняется на клиенте, поэтому учитываем все страницы.
export async function loadCars(query = new URLSearchParams()) {
  const cars = []
  query.set("limit", 100)
  while (true) {
    query.set("offset", cars.length)
    const page = await api("/cars?" + query)
    cars.push(...page.items)
    if (!page.pagination?.has_more || !page.items.length) return cars
  }
}
