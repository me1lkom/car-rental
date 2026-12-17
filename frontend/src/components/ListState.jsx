export function ListState({ list, message }) {
  if (list.loading) return <p className="spec">Загрузка…</p>
  if (list.error) return (
    <div>
      <p className="error">{message}</p>
      <button type="button" className="btn btn-ghost" onClick={list.retry}>Повторить</button>
    </div>
  )
  if (!list.more) return null
  return <button type="button" className="btn btn-ghost" onClick={list.next}>Показать ещё ({list.items.length} из {list.total})</button>
}
