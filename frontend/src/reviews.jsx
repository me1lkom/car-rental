const starter = [
  { name: "Анна", rating: 5, text: "Машина была чистая, по датам всё совпало.", date: "2026-11-02" },
  { name: "Илья", rating: 4, text: "Для города удобно. Навигатор взял отдельно.", date: "2026-10-18" },
  { name: "Мария", rating: 5, text: "Брала на две недели, выдача заняла минут десять.", date: "2026-09-30" },
  { name: "Сергей", rating: 4, text: "Нормальный автомобиль, салон тихий.", date: "2026-09-12" },
  { name: "Ольга", rating: 5, text: "Детское кресло стояло уже в машине, как просила.", date: "2026-08-21" },
  { name: "Павел", rating: 3, text: "В целом хорошо, хотелось бы больше фото до выдачи.", date: "2026-08-04" },
]

function read() {
  try {
    return JSON.parse(localStorage.getItem("vela-reviews")) || []
  } catch {
    return []
  }
}

export function getCarReviews(carId) {
  const own = read().filter((item) => String(item.carId) === String(carId))
  const n = Number(carId) || 0
  const demo = [0, 1, 2].map((shift) => starter[(n + shift) % starter.length])
  return [...own, ...demo]
}

export function addReview(review) {
  localStorage.setItem("vela-reviews", JSON.stringify([review, ...read()]))
}

export function averageRating(list) {
  if (!list.length) return 0
  return list.reduce((sum, item) => sum + item.rating, 0) / list.length
}