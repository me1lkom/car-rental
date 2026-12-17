import { useState } from "react"
import { Link } from "react-router-dom"
import toast from "react-hot-toast"
import { api, formatPrice } from "../../api"
import { Dialog, Request, Select, Table, changes, formValues, useData } from "./common"

const types = { fixed: "Разово", per_day: "За сутки" }

export function Extras({ admin }) {
  const source = useData("/extras")
  const [item, setItem] = useState(null)

  async function save(form) {
    const data = formValues(form, ["price"])
    if (!data.name || (!item.extra_id && !data.code)) return "Укажите название и код."
    if (item.extra_id) {
      const body = changes(data, item)
      if (!Object.keys(body).length) return "Нет изменений."
      await api("/extras/" + item.extra_id, "PATCH", body)
    } else {
      if (source.data.some((row) => row.code === data.code)) return "Такой код уже используется."
      await api("/extras", "POST", data)
    }
    toast.success("Услуга сохранена")
    source.reload()
  }

  return <>
    <div className="desk-heading">
      <h1>Дополнительные услуги</h1>
      <button className="btn" disabled={!source.data} onClick={() => setItem({})}>+ Добавить услугу</button>
    </div>
    <Request source={source}>{(items) => items.length ? (
      <Table headings={["Услуга", "Код", "Цена", "Расчёт", "Действия"]} rows={items} rowKey="extra_id"
        cells={(row) => [
          <b>{row.name}{["delivery", "return_delivery"].includes(row.code) && <small>Системная услуга</small>}</b>,
          row.code, formatPrice(row.price), types[row.pricing_type],
          <div className="desk-tools">
            <button className="desk-link" onClick={() => setItem(row)}>Изменить</button>
            {admin && <Link className="desk-link" to={"/admin/audit?entity_type=extra&entity_id=" + row.extra_id}>Журнал</Link>}
          </div>,
        ]} />
    ) : <p>Услуг пока нет.</p>}</Request>
    {item && <Dialog title={item.extra_id ? "Изменить услугу" : "Новая услуга"} onSubmit={save} onClose={() => setItem(null)}>
      <label>Код<input required maxLength={32} name="code" disabled={!!item.extra_id} defaultValue={item.code} /></label>
      <label>Название<input required maxLength={100} name="name" defaultValue={item.name} /></label>
      <div className="desk-fields">
        <label>Цена, ₽<input type="number" min="1" max="200000" name="price" required defaultValue={item.price} /></label>
        <Select label="Расчёт" name="pricing_type" value={item.pricing_type || "fixed"} options={types} empty="" />
      </div>
      <p className="spec">{item.extra_id ? "Изменение тарифа не повлияет на итоговую сумму ранее созданных аренд." : "После создания изменить код или удалить услугу через API нельзя."}</p>
    </Dialog>}
  </>
}
