import { FavoritesProvider } from "./hooks/useFavorites"
import { Navigate, Route, Routes, useLocation } from "react-router-dom"
import { Footer } from "./components/Footer"
import { Home } from "./pages/Home"
import { Register } from "./pages/Register"
import { Login } from "./pages/Login"
import { Car } from "./pages/Car"
import { Booking } from "./pages/Booking"
import { Done } from "./pages/Done"
import { Account } from "./pages/Account"
import { lazy, Suspense } from "react"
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
  return (
    <FavoritesProvider>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/register" element={<Register />} />
        <Route path="/login" element={<Login />} />
        <Route path="/cars/:id" element={<Car />} />
        <Route path="/booking/:id" element={<ProtectedRoute><Booking /></ProtectedRoute>} />
        <Route path="/done" element={<Done />} />
        <Route path="/account" element={<ProtectedRoute><Account /></ProtectedRoute>} />
        <Route path="/admin/*" element={<ProtectedRoute><Suspense fallback={<p className="page">Загрузка…</p>}><Admin /></Suspense></ProtectedRoute>} />
        <Route path="/contacts" element={<Contacts />} />
        <Route path="/payment/return" element={<ProtectedRoute><PaymentReturn /></ProtectedRoute>} />
      </Routes>
      <Footer />
    </FavoritesProvider>
  )
}