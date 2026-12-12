import { Header } from "../components/Header"
import { office, osmMap } from "../places"

export function Contacts() {
  return (
    <>
      <Header />
      <main className="page">
        <p className="eyebrow">VELA</p>
        <h1>Контакты</h1>
        <section className="salon">
          <div className="panel contact-card">
            <p className="account-kicker">Москва</p>
            <h2>Офис и парковка</h2>
            <p>{office.address}</p>
            <p>МИРЭА, кампус на проспекте Вернадского. Метка на карте стоит у главного корпуса, парковка на той же территории.</p>
            <p><a href={"tel:" + office.phone}>{office.phone}</a></p>
            <p>{office.hours}</p>
            <a href={"https://yandex.ru/maps/?text=" + encodeURIComponent(office.address)} target="_blank" rel="noreferrer">Открыть в Яндекс.Картах</a>
          </div>
          <iframe title="Офис VELA" src={osmMap(office)} loading="lazy" />
        </section>
      </main>
    </>
  )
}