import { lazy, Suspense, useEffect } from "react"
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom"
import { Footer } from "./components/Footer"
import { Home } from "./pages/Home"
import { Register } from "./pages/Register"
import { Login } from "./pages/Login"
import { Car } from "./pages/Car"
import { Booking } from "./pages/Booking"
import { Done } from "./pages/Done"
import { Account } from "./pages/Account"
import { readUser } from "./api"
import { Contacts } from "./pages/Contacts"
import { PaymentReturn } from "./pages/PaymentReturn"

const Admin = lazy(() => import("./pages/Admin"))

function ProtectedRoute({ children }) {
  const user = readUser()
  const location = useLocation()
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search, draft: location.state }} />
  return children
}

export default function App() {
  const navigate = useNavigate()

  // Старые настройки ЮKassa возвращают в кабинет или на главную.
  useEffect(() => {
    const rentalId = sessionStorage.getItem("vela-payment-rental")
    if (!rentalId) return
    sessionStorage.removeItem("vela-payment-rental")
    if (["/", "/account", "/payment/return"].includes(window.location.pathname)) {
      navigate("/payment/return", { replace: true, state: { rentalId } })
    }
  }, [navigate])

  return (
    <>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/register" element={<Register />} />
        <Route path="/login" element={<Login />} />
        <Route path="/cars/:id" element={<Car />} />
        <Route path="/booking/:id" element={<ProtectedRoute><Booking /></ProtectedRoute>} />
        <Route path="/done" element={<Done />} />
        <Route path="/account" element={<ProtectedRoute><Account /></ProtectedRoute>} />
        <Route path="/admin/*" element={<ProtectedRoute>
          <Suspense fallback={<main className="page">Загрузка панели…</main>}><Admin /></Suspense>
        </ProtectedRoute>} />
        <Route path="/contacts" element={<Contacts />} />
        <Route path="/payment/return" element={<ProtectedRoute><PaymentReturn /></ProtectedRoute>} />
      </Routes>
      <Footer />
    </>
  )
}