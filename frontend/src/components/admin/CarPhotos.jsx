import { useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, RefreshCw, Star, Trash2 } from "lucide-react"
import toast from "react-hot-toast"
import { api } from "../../api"
import { CarImage } from "../CarImage"
import { Dialog, errorText } from "./common"

const types = ["image/jpeg", "image/png", "image/webp"]

export function photoForm(files, fields = {}, replace = false) {
  const body = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    if (value !== "" && value != null) body.append(key, value)
  }
  for (const file of files) body.append(replace ? "photo" : "photos", file)
  return body
}

function Preview({ file }) {
  const [src, setSrc] = useState("")
  useEffect(() => {
    const url = URL.createObjectURL(file)
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return src && <img src={src} alt={file.name} />
}

function Controls({ index, count, move, remove, children }) {
  return <div className="desk-photo-controls">
    <button type="button" aria-label="Переместить влево" disabled={!index} onClick={() => move(index, -1)}><ArrowLeft /></button>
    <button type="button" aria-label="Переместить вправо" disabled={index === count - 1} onClick={() => move(index, 1)}><ArrowRight /></button>
    {children}
    <button type="button" aria-label="Удалить фото" onClick={remove}><Trash2 /></button>
  </div>
}

function moved(items, index, step) {
  const result = [...items]
  result.splice(index + step, 0, ...result.splice(index, 1))
  return result
}

export function PhotoPicker({ files, onChange, limit = 10, replace = false, first = true }) {
  const input = useRef(null)
  const [error, setError] = useState("")
  function choose(event) {
    const selected = Array.from(event.target.files)
    event.target.value = ""
    if (!selected.length) return
    const next = replace ? selected : [...files, ...selected]
    if (next.length > limit) return setError("Можно выбрать ещё фото: " + (limit - files.length))
    if (selected.some((file) => !types.includes(file.type))) return setError("Выберите JPEG, PNG или WebP.")
    if (selected.some((file) => !file.size || file.size > 10 * 1024 * 1024)) return setError("Файл пустой или больше 10 МБ.")
    setError("")
    onChange(next)
  }
  return <>
    <p className="spec">JPEG, PNG или WebP · до 10 МБ и 32 Мп без анимации{!replace && first && ". Первое фото станет обложкой."}</p>
    <input hidden ref={input} type="file" aria-label="Файлы фотографий" accept={types.join(",")} multiple={!replace} onChange={choose} />
    <button type="button" className="btn btn-ghost" disabled={!replace && files.length >= limit} onClick={() => input.current.click()}>
      {replace ? "Выбрать файл" : "Выбрать фото · " + files.length + " / " + limit}
    </button>
    {error && <p className="field-error" role="alert">{error}</p>}
    {!!files.length && <div className="desk-photos">
      {files.map((file, i) => <div className="desk-shot" key={i}>
        <Preview file={file} />
        {first && !i && <span>Обложка</span>}
        {!replace && <Controls index={i} count={files.length} move={(i, step) => onChange(moved(files, i, step))}
          remove={() => { setError(""); onChange(files.filter((_, index) => i !== index)) }} />}
      </div>)}
    </div>}
  </>
}

export function CarPhotos({ car, update, reload }) {
  const photos = car.photos || []
  const path = "/cars/" + car.car_id + "/photos"
  const [dialog, setDialog] = useState(null)
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const target = dialog?.photo
  const removing = dialog?.action === "remove"
  const replacing = dialog?.action === "replace"

  function close() {
    setDialog(null)
    setFiles([])
  }

  async function save(suffix, method, body) {
    setBusy(true)
    try {
      const result = await api(path + suffix, method, body)
      update(result)
      toast.success("Галерея обновлена")
    } catch (error) {
      if ([404, 409].includes(error.status) || !error.status || error.status >= 500) {
        close()
        reload()
        toast.error(errorText(error) + " Проверьте галерею перед повтором.")
      } else if (dialog) return errorText(error)
      else toast.error(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  function submit() {
    if (removing) return save("/" + target.id, "DELETE")
    if (replacing) return save("/" + target.id, "PUT", photoForm(files, {}, true))
    return save("", "POST", photoForm(files))
  }

  function move(i, step) {
    const ids = moved(photos, i, step).map((photo) => photo.id)
    save("/order", "PATCH", { photo_ids: ids })
  }

  return <section className="panel" aria-busy={busy}>
    <div className="desk-heading">
      <h2>Фотографии · {photos.length} / 10</h2>
      {!car.deleted_at && photos.length < 10 && <button className="btn btn-ghost" disabled={busy}
        onClick={() => setDialog({ action: "add" })}>Добавить фото</button>}
    </div>
    {!photos.length && <p className="spec">Загруженных фотографий нет. Если указана резервная ссылка, она используется как обложка.</p>}
    {!!photos.length && <fieldset className="desk-photos" disabled={busy}>
      {photos.map((photo, i) => <div className="desk-shot" key={photo.id}>
        <a href={photo.url} target="_blank" rel="noreferrer"><CarImage car={car} src={photo.url} /></a>
        {photo.is_primary && <span>Обложка</span>}
        {!car.deleted_at && <Controls index={i} count={photos.length} move={move} remove={() => setDialog({ action: "remove", photo })}>
          <button type="button" disabled={photo.is_primary} aria-label="Сделать обложкой" title="Сделать обложкой"
            onClick={() => save("/" + photo.id + "/primary", "PATCH")}><Star fill={photo.is_primary ? "currentColor" : "none"} /></button>
          <button type="button" aria-label="Заменить фото" title="Заменить фото" onClick={() => setDialog({ action: "replace", photo })}><RefreshCw /></button>
        </Controls>}
      </div>)}
    </fieldset>}
    {dialog && <Dialog title={removing ? "Удалить фотографию?" : replacing ? "Заменить фотографию" : "Добавить фотографии"}
      onClose={close} onSubmit={submit} disabled={!removing && !files.length} danger={removing}
      submit={removing ? "Удалить" : replacing ? "Заменить" : "Загрузить"}>
      {target && <CarImage className="desk-cover" car={car} src={target.url} />}
      {removing ? <p>Отменить удаление нельзя. {target.is_primary && photos.length > 1 && "Первое оставшееся фото станет обложкой."}</p>
        : <PhotoPicker files={files} onChange={setFiles} limit={replacing ? 1 : 10 - photos.length} replace={replacing} first={!photos.length || target?.is_primary} />}
    </Dialog>}
  </section>
}
