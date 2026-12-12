'use client'

import { useEffect, useRef, useState } from 'react'
import { Camera, CheckCircle2, Image as ImageIcon, Send } from 'lucide-react'
import { api, base, uploadKey } from '../lib/client'
import { covers } from '../lib/covers.mjs'
import { Empty, Header, Loading, Notice } from './shared'

export function Guest({id}) {
  const camera = useRef(null)
  const gallery = useRef(null)
  const [event, setEvent] = useState(null)
  const [error, setError] = useState('')
  const [selection, setSelection] = useState(null)
  const [preview, setPreview] = useState(null)
  const [brokenPreview, setBrokenPreview] = useState(false)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    const load = () => api(base(id) + '/guest', {signal: controller.signal})
      .then(setEvent).catch(cause => {if (!controller.signal.aborted) setError(cause.message)})
    load()
    const timer = setInterval(load, 12_000)
    return () => {controller.abort(); clearInterval(timer)}
  }, [id])

  useEffect(() => {
    if (!selection) {setPreview(null); return}
    const src = URL.createObjectURL(selection.file)
    setPreview(src)
    return () => URL.revokeObjectURL(src)
  }, [selection])

  function choose(change) {
    const file = change.currentTarget.files?.[0]
    change.currentTarget.value = ''
    if (!file) return
    setError('')
    if (file.size > 12 * 1024 * 1024) {setError('A foto deve ter até 12 MB. Escolha outra imagem.'); return}
    setBrokenPreview(false)
    setSelection({file, key: uploadKey()})
  }

  async function upload() {
    setBusy(true)
    setError('')
    try {
      const response = await api(base(id) + '/upload', {
        method: 'POST', body: selection.file, headers: {'x-upload-id': selection.key, 'Content-Type': 'application/octet-stream'},
      })
      setResult(response.status)
      setSelection(null)
    } catch (cause) {setError(cause.message)}
    finally {setBusy(false)}
  }

  const cover = covers[id]
  return <div className="guest-page"><Header guest /><main className="guest-shell">
    {!event && (error ? <div className="guest-content"><Empty title="Evento indisponível">{error}</Empty><button className="button secondary" onClick={() => location.reload()}>Tentar novamente</button></div> : <Loading />)}
    {event && <>
      <div className="guest-cover">{cover ? <img alt="" src={cover} fetchPriority="high" /> : <div className="branded-cover" aria-hidden="true"><Camera /></div>}</div>
      <div className="guest-content"><h1>{event.name}</h1>
        {result ? <div className="guest-success" role="status"><CheckCircle2 size={38} aria-hidden="true" />
          <h2>Foto recebida!</h2><p>{result === 'pending' ? 'O operador vai revisar sua foto antes de exibi-la.' :
            result === 'removed' ? 'Sua foto foi registrada pelo evento.' : 'Sua foto entrou na fila do telão.'}</p>
          {event.open && <button className="button primary" onClick={() => {setResult(null); setError('')}}>Enviar outra foto</button>}
        </div> : !event.open ? <Notice>Os envios deste evento foram encerrados.</Notice> : <>
          <p>Sua foto pode aparecer no telão.</p>
          <input ref={camera} type="file" className="sr-only" tabIndex={-1} aria-label="Arquivo da câmera" accept="image/*" capture="environment" onChange={choose} />
          <input ref={gallery} type="file" className="sr-only" tabIndex={-1} aria-label="Arquivo da galeria" accept="image/*,.heic,.heif" onChange={choose} />
          {selection && preview && !brokenPreview && <img className="guest-preview" src={preview} alt="Prévia da foto selecionada" onError={() => setBrokenPreview(true)} />}
          {selection && brokenPreview && <Notice>Imagem selecionada. A prévia está indisponível neste navegador.</Notice>}
          <Notice error>{error}</Notice>
          <div className="guest-actions">
            {selection ? <>
              <button className="button primary" onClick={upload} disabled={busy}><Send size={21} aria-hidden="true" />{busy ? 'Enviando…' : 'Enviar foto'}</button>
              <button className="button secondary" disabled={busy} onClick={() => {setError(''); setSelection(null)}}>Escolher outra foto</button>
            </> : <>
              <button className="button primary" onClick={() => camera.current.click()}><Camera size={22} aria-hidden="true" />Tirar foto</button>
              <button className="button secondary" onClick={() => gallery.current.click()}><ImageIcon size={22} aria-hidden="true" />Escolher da galeria</button>
            </>}
          </div>
          <small>Ao enviar, você autoriza a exibição desta foto no telão do evento.</small>
        </>}
      </div>
    </>}
  </main></div>
}

