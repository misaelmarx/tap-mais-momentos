'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Maximize, Minimize, Pause, Play, SkipForward } from 'lucide-react'
import { base, photoSrc, send } from '../lib/client'
import { nextPhoto } from '../lib/playlist.mjs'
import { Loading, Login, Notice } from './shared'

export function Screen({id}) {
  const stage = useRef(null)
  const cache = useRef(new Map())
  const pending = useRef(new Map())
  const engine = useRef({current: null, normal: null, shown: new Map(), preferNew: true, cycle: 0})
  const snapshot = useRef(null)
  const disconnected = useRef(false)
  const label = useRef(null)
  const pulse = useRef(null)
  const [data, setData] = useState(null)
  const [frame, setFrame] = useState(null)
  const [previous, setPrevious] = useState(null)
  const [offline, setOffline] = useState(false)
  const [unauthorized, setUnauthorized] = useState(false)
  const [error, setError] = useState('')
  const [controlError, setControlError] = useState('')
  const [paused, setPaused] = useState(false)
  const [full, setFull] = useState(false)
  const [controls, setControls] = useState(true)

  useEffect(() => {
    if (unauthorized) return
    let tag = ''
    let active = true
    let controller
    let timeout
    async function refresh() {
      if (controller) return
      controller = new AbortController()
      const signal = controller.signal
      timeout = setTimeout(() => controller?.abort(), 4500)
      try {
        const response = await fetch(base(id) + '/screen', {
          signal, cache: 'no-store', headers: tag ? {'If-None-Match': tag} : {},
        })
        if (!active) return
        if (response.status === 401) {
          snapshot.current = null
          setData(null)
          setFrame(null)
          setPrevious(null)
          engine.current = {current: null, normal: null, shown: new Map(), preferNew: true, cycle: 0}
          for (const url of cache.current.values()) URL.revokeObjectURL(url)
          cache.current.clear()
          setUnauthorized(true)
          return
        }
        if (response.status !== 304) {
          if (!response.ok) throw new Error(response.status === 404 ? 'Evento indisponível.' : 'O telão perdeu a conexão.')
          const payload = await response.json()
          if (!active) return
          tag = response.headers.get('etag') || ''
          snapshot.current = payload
          setData(payload)
        }
        disconnected.current = false
        setOffline(false)
        setError('')
      } catch (cause) {
        if (!active) return
        disconnected.current = true
        setOffline(true)
        if (!snapshot.current) setError(cause.message === 'Evento indisponível.' ? cause.message : 'Conexão indisponível. Tentando novamente…')
      } finally {
        clearTimeout(timeout)
        controller = null
      }
    }
    refresh()
    const timer = setInterval(refresh, 1700)
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('tap-event-' + id) : null
    if (channel) channel.onmessage = refresh
    return () => {active = false; controller?.abort(); clearTimeout(timeout); clearInterval(timer); channel?.close()}
  }, [id, unauthorized])

  const preload = useCallback(async photo => {
    const existing = cache.current.get(photo)
    if (existing || pending.current.has(photo)) return existing || pending.current.get(photo)
    const job = (async () => {
      let url
      try {
        const response = await fetch(photoSrc(id, photo, 'full'), {signal: AbortSignal.timeout(3800)})
        if (!response.ok) return null
        url = URL.createObjectURL(await response.blob())
        const image = new window.Image()
        image.src = url
        await image.decode()
        if (!snapshot.current?.photos.some(entry => entry.id === photo)) {
          URL.revokeObjectURL(url)
          return null
        }
        cache.current.set(photo, url)
        return url
      } catch {
        if (url) URL.revokeObjectURL(url)
        return null
      }
    })()
    pending.current.set(photo, job)
    try {return await job}
    finally {pending.current.delete(photo)}
  }, [id])

  useEffect(() => {
    const urls = cache.current
    return () => {
      snapshot.current = null
      for (const url of urls.values()) URL.revokeObjectURL(url)
      urls.clear()
    }
  }, [])

  const advance = useCallback(async (force = false) => {
    const model = engine.current
    const currentData = snapshot.current
    if (!currentData || (model.working && !force)) return
    model.working = true
    const cycle = ++model.cycle
    const blocked = new Set()
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const eligible = disconnected.current
          ? currentData.photos.filter(photo => cache.current.has(photo.id)) : currentData.photos
        const candidate = nextPhoto(eligible, {...model, skip: blocked})
        if (!candidate) return
        const src = await preload(candidate.id)
        if (cycle !== model.cycle) return
        const latest = snapshot.current?.photos.find(photo => photo.id === candidate.id)
        if (!src || !latest) {blocked.add(candidate.id); continue}
        const old = model.current
        model.current = candidate.id
        model.shown.set(candidate.id, latest.published)
        model.preferNew = !candidate.fresh
        if (!candidate.fresh) model.normal = candidate.id
        const oldSrc = old && cache.current.get(old)
        setPrevious(oldSrc && snapshot.current.photos.some(photo => photo.id === old) ? {id: old, src: oldSrc} : null)
        setFrame({id: candidate.id, src})
        return
      }
    } finally {
      if (cycle === model.cycle) model.working = false
    }
  }, [preload])

  useEffect(() => {
    if (!data) return
    const model = engine.current
    const allowed = new Set(data.photos.map(photo => photo.id))
    for (const [id, url] of cache.current) {
      if (!allowed.has(id)) {URL.revokeObjectURL(url); cache.current.delete(id)}
    }
    if (model.current && !allowed.has(model.current)) {
      model.current = null
      model.cycle++
      model.working = false
      setFrame(null)
      setPrevious(null)
    }
    if (!model.current) advance()
    else {
      const upcoming = nextPhoto(data.photos, model)
      if (upcoming) preload(upcoming.id)
    }
  }, [data, advance, preload])

  const slideSeconds = data?.event.seconds
  const frameId = frame?.id
  useEffect(() => {
    if (!slideSeconds || paused) return
    const interval = setInterval(() => advance(), slideSeconds * 1000)
    return () => clearInterval(interval)
  }, [slideSeconds, paused, frameId, advance])

  useEffect(() => {
    if (!frame || !data) return
    const upcoming = nextPhoto(data.photos, engine.current)
    if (upcoming) preload(upcoming.id)
    for (const [photo, url] of cache.current) {
      if (cache.current.size <= 28) break
      if (![frame.id, previous?.id, upcoming?.id].includes(photo)) {
        cache.current.delete(photo)
        URL.revokeObjectURL(url)
      }
    }
    if (previous) {
      const timer = setTimeout(() => setPrevious(null), 400)
      return () => clearTimeout(timer)
    }
  }, [frame, previous, data, preload])

  useEffect(() => {
    if (unauthorized) return
    function heartbeat() {
      if (!snapshot.current) return
      send(base(id) + '/screen', {current: engine.current.current}).catch(() => {})
    }
    pulse.current = heartbeat
    const interval = setInterval(heartbeat, 4000)
    return () => {clearInterval(interval); pulse.current = null}
  }, [id, unauthorized])

  useEffect(() => {pulse.current?.()}, [frame, data])

  useEffect(() => {
    const change = () => {
      setFull(Boolean(document.fullscreenElement))
      setControls(true)
    }
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])

  const reveal = useCallback(() => {
    setControls(true)
    clearTimeout(label.current)
    if (document.fullscreenElement) label.current = setTimeout(() => setControls(false), 3200)
  }, [])

  useEffect(() => {
    if (full) reveal()
    return () => clearTimeout(label.current)
  }, [full, reveal])

  async function toggleFull() {
    setControlError('')
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else if (stage.current?.requestFullscreen) {
        await stage.current.requestFullscreen()
        stage.current.focus({preventScroll: true})
      }
      else setControlError('Use a opção de tela cheia do navegador.')
    } catch {setControlError('Use a opção de tela cheia do navegador.')}
  }

  if (unauthorized) return <Login event url={base(id) + '/login'} onLogin={() => setUnauthorized(false)} />
  if (!data) return <main className="stage stage-loading">{error ? <Notice error>{error}</Notice> : <Loading />}</main>
  const {event, photos} = data
  const visible = frame && photos.some(photo => photo.id === frame.id)
  const old = previous && photos.some(photo => photo.id === previous.id)
  return <main className="stage" ref={stage} tabIndex={-1} onPointerMove={reveal} onFocus={reveal}>
    {visible ? <>
      {old && <div className="screen-frame outgoing" aria-hidden="true">
        {event.backdrop === 'blur' && <img className="screen-blur" src={previous.src} alt="" />}
        <img className="screen-photo" src={previous.src} alt="" />
      </div>}
      <div className={'screen-frame ' + (old ? 'incoming' : '')} key={frame.id}>
        {event.backdrop === 'blur' && <img className="screen-blur" src={frame.src} alt="" />}
        <img className="screen-photo" src={frame.src} alt="Foto do evento em exibição" />
      </div>
    </> : <div className="screen-opening"><div className="screen-mark" aria-hidden="true">+</div>
      <h1>{event.name}</h1>
      {event.open && <><img className="screen-qr" src={base(id) + '/qr'} alt="QR Code para enviar fotos" />
        <p>Envie sua foto para o telão</p></>}
    </div>}
    {!full && <div className="stage-header"><span><Camera size={19} aria-hidden="true" /> {event.name}</span>
      {offline && <span role="status">Conexão interrompida</span>}</div>}
    <div className={'screen-controls ' + (controls ? '' : 'hide-controls')}>
      {controlError && <Notice>{controlError}</Notice>}
      {offline && full && controls && <span role="status">Sem conexão</span>}
      <button className="button screen-button" onClick={() => setPaused(!paused)}>
        {paused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}<span>{paused ? 'Continuar' : 'Pausar'}</span>
      </button>
      <button className="button screen-button" disabled={photos.length < 2} onClick={() => advance(true)}>
        <SkipForward size={18} aria-hidden="true" /><span>Próxima</span></button>
      <button className="button screen-button" onClick={toggleFull}>
        {full ? <Minimize size={18} aria-hidden="true" /> : <Maximize size={18} aria-hidden="true" />}<span>{full ? 'Sair da tela cheia' : 'Tela cheia'}</span>
      </button>
    </div>
  </main>
}

