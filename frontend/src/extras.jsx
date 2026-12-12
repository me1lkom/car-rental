export const extras = [
  { id: "seat", name: "Детское кресло", price: 500, text: "На каждое сутки аренды" },
  { id: "nav", name: "Навигатор", price: 300, text: "На каждое сутки аренды" },
  { id: "driver", name: "Второй водитель", price: 700, text: "На каждое сутки аренды" },
  { id: "wifi", name: "Wi-Fi", price: 400, text: "Роутер в машине, за сутки" },
]

export function extraSum(ids, days) {
  const perDay = extras.filter((item) => ids.includes(item.id)).reduce((sum, item) => sum + item.price, 0)
  return { perDay, total: perDay * Math.max(days, 0) }
}