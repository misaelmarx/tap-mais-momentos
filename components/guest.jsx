'use client'

import { useEffect, useRef, useState } from 'react'
import { Camera, CheckCircle2, Image as ImageIcon, Repeat2, Send } from 'lucide-react'
import { api, base, uploadKey } from '../lib/client'
import { makeBoomerang } from '../lib/boomerang'
import { maxCaption, readBoomerang } from '../lib/event-options.mjs'
import { Boomerang } from './boomerang'
import { covers } from '../lib/covers.mjs'
import { Empty, Header, Loading, Notice } from './shared'

export function Guest({id}) {
  const camera = useRef(null)
  const gallery = useRef(null)
  const video = useRef(null)
  const videoCamera = useRef(null)
  const [event, setEvent] = useState(null)
  const [error, setError] = useState('')
  const [selection, setSelection] = useState(null)
  const [preview, setPreview] = useState(null)
  const [brokenPreview, setBrokenPreview] = useState(false)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [encoding, setEncoding] = useState(false)
  const [videoOptions, setVideoOptions] = useState(false)
  const [caption, setCaption] = useState('')
  const [challenge, setChallenge] = useState('')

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

  async function chooseVideo(change) {
    const file = change.currentTarget.files?.[0]
    change.currentTarget.value = ''
    if (!file) return
    setError('')
    setEncoding(true)
    setVideoOptions(false)
    try {setSelection({...await makeBoomerang(file), key: uploadKey()})}
    catch (cause) {setError(cause.message)}
    finally {setEncoding(false)}
  }

  async function upload() {
    setBusy(true)
    setError('')
    try {
      const response = await api(base(id) + '/upload', {
        method: 'POST', body: selection.file, headers: {
          'x-upload-id': selection.key, 'Content-Type': 'application/octet-stream',
          'x-caption': encodeURIComponent(caption), 'x-challenge': encodeURIComponent(event.challenges.includes(challenge) ? challenge : ''),
          ...(selection.animation ? {'x-boomerang': selection.animation} : {}),
        },
      })
      setResult({status: response.status, animation: Boolean(selection.animation)})
      setCaption('')
      setChallenge('')
      setSelection(null)
    } catch (cause) {setError(cause.message)}
    finally {setBusy(false)}
  }

  const cover = covers[id]
  const animation = selection?.animation && readBoomerang(selection.animation)
  return <div className="guest-page"><Header guest /><main className={selection ? "guest-shell is-editing" : "guest-shell"}>
    {!event && (error ? <div className="guest-content"><Empty title="Evento indisponível">{error}</Empty><button className="button secondary" onClick={() => location.reload()}>Tentar novamente</button></div> : <Loading />)}
    {event && <>
      <div className="guest-cover">{cover ? <img alt="" src={cover} fetchPriority="high" /> : <div className="branded-cover" aria-hidden="true"><Camera /></div>}</div>
      <div className="guest-content"><h1>{event.name}</h1>
        {result ? <div className="guest-success" role="status"><CheckCircle2 size={38} aria-hidden="true" />
          <h2>{result.animation ? 'Boomerang recebido!' : 'Foto recebida!'}</h2><p>{result.status === 'pending' ? 'O operador vai revisar o envio antes de exibi-lo.' :
            result.status === 'removed' ? 'Seu envio foi registrado pelo evento.' : 'Seu envio entrou na fila do telão.'}</p>
          {event.open && <button className="button primary" onClick={() => {setResult(null); setError('')}}>Enviar outra foto</button>}
        </div> : !event.open ? <Notice>Os envios deste evento foram encerrados.</Notice> : <>
          <p>Sua foto pode aparecer no telão.</p>
          <input ref={camera} type="file" className="sr-only" tabIndex={-1} aria-label="Arquivo da câmera" accept="image/*" capture="environment" onChange={choose} />
          <input ref={gallery} type="file" className="sr-only" tabIndex={-1} aria-label="Arquivo da galeria" accept="image/*,.heic,.heif" onChange={choose} />
          <input ref={videoCamera} type="file" className="sr-only" tabIndex={-1} aria-label="Gravação do boomerang" accept="video/*" capture="environment" onChange={chooseVideo} />
          <input ref={video} type="file" className="sr-only" tabIndex={-1} aria-label="Vídeo do boomerang" accept="video/*" onChange={chooseVideo} />
          {event.challenges.length > 0 && <div className="guest-field">
            <label htmlFor="challenge">Desafio fotográfico <small>Opcional</small></label>
            <select id="challenge" value={event.challenges.includes(challenge) ? challenge : ''} onChange={e => setChallenge(e.target.value)}>
              <option value="">Envio livre</option>{event.challenges.map(item => <option key={item}>{item}</option>)}
            </select>
          </div>}
          {encoding && <Notice>Preparando o boomerang neste celular…</Notice>}
          {animation && preview && <Boomerang src={preview} frames={animation} className="guest-preview" />}
          {selection && preview && !animation && !brokenPreview && <img className="guest-preview" src={preview} alt="Prévia da foto selecionada" onError={() => setBrokenPreview(true)} />}
          {selection && !animation && brokenPreview && <Notice>Imagem selecionada. A prévia está indisponível neste navegador.</Notice>}
          {selection && <div className="guest-field">
            <label htmlFor="caption">Mensagem <small>Opcional</small></label>
            <textarea id="caption" maxLength={maxCaption} rows={2} value={caption} onChange={e => setCaption(e.target.value)}
              placeholder="Deixe uma dedicatória para aparecer no telão" />
          </div>}
          <Notice error>{error}</Notice>
          <div className="guest-actions">
            {selection ? <>
              <button className="button primary" onClick={upload} disabled={busy}><Send size={21} aria-hidden="true" />{busy ? 'Enviando…' : animation ? 'Enviar boomerang' : 'Enviar foto'}</button>
              <button className="button secondary" disabled={busy} onClick={() => {setError(''); setSelection(null)}}>Escolher outra foto</button>
            </> : <>
              <button className="button primary" disabled={encoding} onClick={() => camera.current.click()}><Camera size={22} aria-hidden="true" />Tirar foto</button>
              <button className="button secondary" disabled={encoding} onClick={() => gallery.current.click()}><ImageIcon size={22} aria-hidden="true" />Escolher da galeria</button>
              <button className="button secondary" disabled={encoding} aria-expanded={videoOptions}
                onClick={() => setVideoOptions(open => !open)}><Repeat2 size={22} aria-hidden="true" /> Criar boomerang</button>
              {videoOptions && <div className="boomerang-options">
                <button className="text-action" onClick={() => videoCamera.current.click()}>Gravar vídeo</button>
                <button className="text-action" onClick={() => video.current.click()}>Escolher vídeo</button>
                <small>Usa até os primeiros 3 segundos do vídeo, sem áudio.</small>
              </div>}
            </>}
          </div>
          <small>Ao enviar, você autoriza a exibição desta mídia no telão do evento.</small>
        </>}
      </div>
    </>}
  </main></div>
}

