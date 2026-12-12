export function DateFields({ startName = "start", endName = "end", start = "", end = "" }) {
  return (
    <div className="two">
      <label>Дата выдачи<input name={startName} type="date" defaultValue={start} /></label>
      <label>Дата возврата<input name={endName} type="date" defaultValue={end} /></label>
    </div>
  )
}