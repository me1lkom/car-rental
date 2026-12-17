export function DateFields({ start, end, onChange }) {
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" })
  return (
    <div className="two">
      <label>Дата выдачи<input type="date" required={Boolean(end)} min={today} value={start} onChange={(event) => {
        const value = event.target.value
        onChange({ start: value, end: end < value ? "" : end })
      }} /></label>
      <label>Дата возврата<input type="date" required={Boolean(start)} min={start || today} value={end}
        onChange={(event) => onChange({ start, end: event.target.value })} /></label>
    </div>
  )
}
