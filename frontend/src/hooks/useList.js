import { useEffect, useState } from "react"
import { api } from "../api"

export function useList(path, limit = 10) {
  const [result, setResult] = useState({ items: [] })
  const [status, setStatus] = useState("all")
  const [offset, setOffset] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(false)
    const query = new URLSearchParams({ limit, offset })
    if (status !== "all") query.set("status", status)
    api(path + "?" + query)
      .then((data) => {
        if (!active) return
        const rows = Array.isArray(data) ? data : data.items
        setResult((previous) => ({
          items: offset ? [...previous.items, ...rows] : rows,
          more: data.pagination?.has_more,
          total: data.pagination?.total ?? rows.length,
        }))
      })
      .catch(() => { if (active) setError(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [path, limit, offset, attempt, status])

  function reload() {
    setOffset(0)
    setAttempt((n) => n + 1)
  }

  function filter(value) {
    if (status === value) return
    setStatus(value)
    setResult({ items: [] })
    setLoading(true)
    setOffset(0)
  }

  function replace(key, row) {
    setResult((previous) => ({
      ...previous,
      items: previous.items.map((item) => item[key] === row[key] ? row : item),
    }))
  }

  return { ...result, loading, error, reload, status, filter, replace, next: () => setOffset(result.items.length),
    retry: () => setAttempt((n) => n + 1) }
}
