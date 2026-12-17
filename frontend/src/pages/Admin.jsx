import { useEffect } from "react"
import { Link, Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom"
import { Header } from "../components/Header"
import { canManage } from "../api"
import { ReviewModeration } from "../components/admin/ReviewModeration"
import { Request, useData } from "../components/admin/common"
import { Dashboard } from "../components/admin/Dashboard"
import { Rentals, RentalDetails } from "../components/admin/Rentals"
import { Cars, CarDetails } from "../components/admin/Cars"
import { Extras } from "../components/admin/Extras"
import { Users, UserDetails } from "../components/admin/Users"
import { Audit } from "../components/admin/Audit"
import "../components/admin/admin.css"

const sections = { "": "Сводка", rentals: "Аренды", cars: "Автопарк", extras: "Доп. услуги", reviews: "Отзывы" }
const restricted = { users: "Пользователи", audit: "Журнал действий" }

function Menu({ items }) {
  return <nav>{Object.entries(items).map(([path, title]) => (
    <NavLink key={path} to={path ? "/admin/" + path : "/admin"} end={!path}>{title}</NavLink>
  ))}</nav>
}

export default function Admin() {
  const profile = useData("/auth/me")
  const { pathname, search } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname, search])
  const detail = pathname.match(/^\/admin\/(cars|users|rentals)\/([^/]+)\/?$/)
  if (detail && !/^[1-9]\d*$/.test(detail[2])) return <Navigate to={"/admin/" + detail[1]} replace />
  return (
    <>
      {profile.data && <Header profile={profile.data} />}
      <main className="page desk">
        <Request source={profile}>{(user) => {
          if (!canManage(user)) return <Navigate to="/account" replace />
          const admin = user.role === "admin"
          return (
            <>
              <aside className="panel desk-nav">
                <p className="eyebrow">{admin ? "Администратор" : "Менеджер"}</p>
                <Menu items={sections} />
                {admin && <Menu items={restricted} />}
                <Link to="/account">← Личный кабинет</Link>
              </aside>
              <div className="desk-content" key={pathname}>
                <Routes>
                  <Route index element={<Dashboard user={user} />} />
                  <Route path="rentals" element={<Rentals />} />
                  <Route path="rentals/:id" element={<RentalDetails admin={admin} demoEnabled={user.can_use_rental_demo === true} />} />
                  <Route path="cars" element={<Cars admin={admin} />} />
                  <Route path="cars/:id" element={<CarDetails admin={admin} />} />
                  <Route path="extras" element={<Extras admin={admin} />} />
                  <Route path="reviews" element={<ReviewModeration user={user} />} />
                  {admin && <Route path="users" element={<Users />} />}
                  {admin && <Route path="users/:id" element={<UserDetails user={user} />} />}
                  {admin && <Route path="audit" element={<Audit />} />}
                  <Route path="*" element={<Navigate to="/admin" replace />} />
                </Routes>
              </div>
            </>
          )
        }}</Request>
      </main>
    </>
  )
}
