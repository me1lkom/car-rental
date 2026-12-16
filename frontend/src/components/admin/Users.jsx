import { useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import toast from "react-hot-toast"
import { api, carName } from "../../api"
import { BackLink, Dialog, Filters, Id, List, Request, Select, Table, changes, dateTime, formValues, roles, useData, useList } from "./common"

function UserForm({ person, close, reload }) {
  const navigate = useNavigate()
  async function save(form) {
    const values = formValues(form)
    if (Object.values(values).some((value) => !value)) return "Заполните все поля."
    if (person) {
      const body = changes(values, person)
      if (!Object.keys(body).length) return "Нет изменений."
      await api("/users/" + person.user_id + "/admin", "PATCH", body)
      reload()
    } else {
      const created = await api("/users", "POST", values)
      navigate("/admin/users/" + created.user_id)
    }
    toast.success("Данные сохранены")
  }
  return (
    <Dialog title={person ? "Изменить профиль" : "Новый клиент"} onClose={close} onSubmit={save}>
      <div className="desk-fields">
        <label>Имя<input name="name" required maxLength={50} defaultValue={person?.name} /></label>
        <label>Фамилия<input name="surname" required maxLength={50} defaultValue={person?.surname} /></label>
      </div>
      <label>Почта<input type="email" name="email" required maxLength={255} defaultValue={person?.email} /></label>
      <label>Телефон<input type="tel" name="phone" required maxLength={30} defaultValue={person?.phone} /></label>
      {!person && <label>Пароль<input type="password" autoComplete="new-password" name="password" required minLength={8} placeholder="Минимум 8 символов" /></label>}
    </Dialog>
  )
}

function UserState({ person }) {
  return <span className={"desk-badge " + (person.blocked_at ? "rejected" : "active")}>{person.blocked_at ? "Заблокирован" : "Активен"}</span>
}

export function Users() {
  const list = useList("/users", ["search", "user_id", "role", "blocked"])
  const f = list.filters
  const [creating, setCreating] = useState(false)
  return <>
    <div className="desk-heading">
      <h1>Пользователи</h1>
      <button className="btn" onClick={() => setCreating(true)}>+ Создать клиента</button>
    </div>
    <Filters list={list}>
      <label className="desk-search">Поиск<input name="search" defaultValue={f.search} maxLength={100} placeholder="ФИО, почта, телефон" /></label>
      <Id name="user_id" label="№ пользователя" values={f} />
      <Select label="Роль" name="role" options={roles} value={f.role} />
      <Select label="Статус" name="blocked" options={{ true: "Заблокированные", false: "Активные" }} value={f.blocked} />
    </Filters>
    <List list={list}>{(items) => (
      <Table headings={["Пользователь", "Контакты", "Роль", "Статус"]} rows={items} rowKey="user_id"
        to={(u) => "/admin/users/" + u.user_id}
        cells={(u) => [<b>{u.name} {u.surname}<small>№{u.user_id}</small></b>,
          <>{u.phone}<small>{u.email}</small></>, roles[u.role], <UserState person={u} />]} />
    )}</List>
    {creating && <UserForm close={() => setCreating(false)} />}
  </>
}

export function UserDetails({ user }) {
  const { id } = useParams()
  const source = useData("/users/" + id)
  const [modal, setModal] = useState("")
  const close = () => setModal("")
  async function changeAccess(form, reason) {
    if (source.data.user_id === user.user_id) return "Нельзя заблокировать свой аккаунт."
    const action = source.data.blocked_at ? "unblock" : "block"
    await api("/users/" + id + "/" + action, "PATCH", reason ? { reason } : undefined)
    toast.success("Доступ изменён")
    source.reload()
  }
  return <>
    <BackLink path="/admin/users">← Все пользователи</BackLink>
    <Request source={source}>{(person) => <>
      <div className="desk-heading">
        <h1>{person.name} {person.surname}</h1>
        <UserState person={person} />
      </div>
      <div className="panel">
        <h2>{roles[person.role]} №{id}</h2>
        <p>{person.email} · {person.phone}</p>
        <p className="spec">Регистрация · {dateTime(person.created_at)}</p>
        {person.blocked_at && <p>Заблокирован · {dateTime(person.blocked_at)}</p>}
        <div className="desk-tools">
          {!person.blocked_at && <button className="btn" onClick={() => setModal("edit")}>Изменить профиль</button>}
          {person.user_id !== user.user_id && <button className="btn btn-ghost" onClick={() => setModal("access")}>{person.blocked_at ? "Разблокировать" : "Заблокировать"}</button>}
        </div>
      </div>
      <div className="desk-tools">
        <Link className="desk-link" to={"/admin/rentals?user_id=" + id}>Аренды</Link>
        <Link className="desk-link" to={"/admin/reviews?user_id=" + id}>Отзывы</Link>
        <Link className="desk-link" to={"/admin/audit?entity_type=user&entity_id=" + id}>Изменения профиля</Link>
        <Link className="desk-link" to={"/admin/audit?actor_id=" + id}>Действия пользователя</Link>
      </div>
      {!!person.favorite_cars?.length && <section className="panel">
        <h2>Избранное</h2>
        {person.favorite_cars.map((car) => <p key={car.car_id}><Link className="desk-link" to={"/admin/cars/" + car.car_id}>{carName(car)} · {car.license_plate}</Link></p>)}
      </section>}
      {modal === "edit" && <UserForm person={person} close={close} reload={source.reload} />}
      {modal === "access" && <Dialog title={person.blocked_at ? "Вернуть доступ?" : "Заблокировать пользователя?"}
        reason={person.blocked_at ? "optional" : "required"} danger={!person.blocked_at} submit={person.blocked_at ? "Разблокировать" : "Заблокировать"} onClose={close} onSubmit={changeAccess}>
        <p>{person.name} {person.surname} · {person.email}</p>
        {!person.blocked_at && <p>Активные сеансы пользователя завершатся.</p>}
      </Dialog>}
    </>}</Request>
  </>
}
