import { Link } from "react-router-dom"
import { useEffect, useState } from "react"
import { api, canManage, clearUser } from "../api"

export function Header() {
  const [user, setUser] = useState(null)

  useEffect(() => {
    api("/auth/me")
      .then(setUser)
      .catch(() => setUser(null))
  }, [])

  async function logout() {
    try { await api("/auth/logout", "POST") } catch {}
    clearUser()
    window.location.href = "/login"
  }

  return (
    <header className="header">
      <div className="page header-inner">
        <div className="header-left">
          <Link to="/" className="logo">VELA</Link>
          <nav>
            <Link to="/">Автопарк</Link>
            <Link to="/contacts">Контакты</Link>
            {user && <Link to="/account">Кабинет</Link>}
            {canManage(user) && <Link to="/admin">Админ</Link>}
          </nav>
        </div>

        <div className="header-right">
          <a href="tel:+74951234567">+7 495 123-45-67</a>

          {user ? (
            <Link to="/account" className="user-name">{user.name}</Link>
          ) : (
            <Link to="/login">Войти</Link>
          )}
        </div>
      </div>
    </header>
  )
}