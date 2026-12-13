'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Maximize, Minimize, Pause, Play, SkipForward } from 'lucide-react'
import { base, photoSrc, send } from '../lib/client'
import { readBoomerang } from '../lib/event-options.mjs'
import { Boomerang } from './boomerang'
import { nextPhoto } from '../lib/playlist.mjs'
import { Brand, Loading, Login, Notice } from './shared'

function freshEngine() {
  return {current: null, normal: null, shown: new Map(), preferNew: true, cycle: 0, slides: 0, adIndex: 0, ad: null, highlight: null}
}

function mediaTiles(data, highlighted) {
  if (highlighted) return 1
  if (data.event.layout === 'pair') return 2
  if (data.event.layout === 'grid') return 4
  if (data.event.layout === 'auto') return data.photos.length >= 4 ? 4 : data.photos.length >= 2 ? 2 : 1
  return 1
}

function OnScreen({slide, photos, frameUrl, backdrop, paused, outgoing}) {
  if (slide.ad) return <img className="screen-photo" src={slide.src} alt={outgoing ? '' : 'Publicidade'} />
  const tiles = slide.tiles.filter(tile => photos.some(photo => photo.id === tile.id))
  return <>
    {backdrop === 'blur' && tiles.length === 1 && !tiles[0].frames && <img className="screen-blur" src={tiles[0].src} alt="" />}
    <div className={'screen-mosaic tiles-' + tiles.length}>
      {tiles.map(tile => <div className="screen-tile" key={tile.id}>
        {tile.frames
          ? <Boomerang src={tile.src} frames={tile.frames} paused={paused || outgoing} className="screen-photo" />
          : <img className="screen-photo" src={tile.src} alt={outgoing ? '' : 'Foto do evento em exibição'} />}
        {!outgoing && (tile.caption || tile.challenge) && <div className="screen-caption">
          {tile.challenge && <small>{tile.challenge}</small>}{tile.caption && <p>{tile.caption}</p>}
        </div>}
      </div>)}
    </div>
    {frameUrl && <img src={frameUrl} alt="" className="screen-artwork" />}
  </>
}

export function Screen({id}) {
  const stage = useRef(null)
  const cache = useRef(new Map())
  const pending = useRef(new Map())
  const engine = useRef(null)
  const snapshot = useRef(null)
  const disconnected = useRef(false)
  const label = useRef(null)
  const pulse = useRef(null)
  const activeSlide = useRef(null)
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
    engine.current ||= freshEngine()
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
          engine.current = freshEngine()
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
        const isArt = photo.startsWith('art:')
        const endpoint = isArt ? base(id) + '/art/' + photo.slice(4) : photoSrc(id, photo, 'full')
        const response = await fetch(endpoint, {signal: AbortSignal.timeout(3800)})
        if (!response.ok) return null
        url = URL.createObjectURL(await response.blob())
        const image = new window.Image()
        image.src = url
        await image.decode()
        const stillAvailable = isArt
          ? snapshot.current?.assets.some(asset => asset.id === photo.slice(4))
          : snapshot.current?.photos.some(entry => entry.id === photo)
        if (!stillAvailable) {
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
    const highlighted = currentData.photos.find(photo => photo.id === currentData.event.highlight)
    if (highlighted && model.highlight === highlighted.id && model.current === highlighted.id && !model.ad && !force) return
    model.working = true
    const cycle = ++model.cycle
    try {
      const ads = currentData.assets.filter(asset => asset.kind === 'ad')
      if (!highlighted && !model.ad && model.slides >= currentData.event.adEvery && ads.length) {
        const ad = ads[model.adIndex % ads.length]
        const src = await preload('art:' + ad.id)
        if (cycle !== model.cycle) return
        if (src && snapshot.current?.assets.some(asset => asset.id === ad.id)) {
          model.ad = ad.id
          model.adIndex++
          model.slides = 0
          setPrevious(null)
          setFrame({id: ad.id, ad: true, src})
          return
        }
      }

      const eligible = disconnected.current
        ? currentData.photos.filter(photo => cache.current.has(photo.id)) : currentData.photos
      const slots = mediaTiles(currentData, Boolean(highlighted))
      const selection = []
      const blocked = new Set()
      let mostRecent = null
      for (let attempt = 0; attempt < Math.min(eligible.length, slots + 3) && selection.length < slots; attempt++) {
        const candidate = highlighted
          ? {id: highlighted.id, fresh: false}
          : nextPhoto(eligible, {...model, current: selection.length || model.ad ? null : model.current, skip: blocked})
            || eligible.find(photo => !blocked.has(photo.id))
        if (!candidate) break
        blocked.add(candidate.id)
        const src = await preload(candidate.id)
        if (cycle !== model.cycle) return
        const latest = snapshot.current?.photos.find(photo => photo.id === candidate.id)
        if (!src || !latest) {
          if (highlighted) break
          continue
        }
        mostRecent = latest
        selection.push({...latest, frames: readBoomerang(latest.frames), src})
        model.shown.set(candidate.id, latest.published)
        if (!highlighted) {
          model.preferNew = !candidate.fresh
          if (!candidate.fresh) model.normal = candidate.id
        }
      }
      model.highlight = highlighted?.id || null
      if (!mostRecent) return
      model.current = selection[0].id
      model.ad = null
      if (!highlighted) model.slides++
      const next = {id: selection[0].id, turn: cycle, tiles: selection}
      setFrame(old => {
        const unchanged = old?.tiles?.length === selection.length && old.tiles.every((tile, index) => tile.id === selection[index].id)
        return unchanged ? old : next
      })
    } finally {
      if (cycle === model.cycle) model.working = false
    }
  }, [preload])

  const [decorations, setDecorations] = useState({})
  useEffect(() => {
    if (!data) return
    const model = engine.current
    const allowed = new Set([...data.photos.map(photo => photo.id), ...data.assets.map(asset => 'art:' + asset.id)])
    for (const [key, url] of cache.current) {
      if (!allowed.has(key)) {URL.revokeObjectURL(url); cache.current.delete(key)}
    }
    const artwork = data.assets.find(asset => asset.kind === 'frame')
    let active = true
    if (artwork) preload('art:' + artwork.id).then(url => {
      if (active && url) setDecorations({id: artwork.id, url})
    })
    const ads = data.assets.filter(asset => asset.kind === 'ad')
    if (ads.length) preload('art:' + ads[model.adIndex % ads.length].id)

    const highlight = data.photos.some(photo => photo.id === data.event.highlight) ? data.event.highlight : null
    const current = model.current && allowed.has(model.current)
    if (!data.photos.length) {
      model.current = null
      model.ad = null
      model.highlight = null
      model.cycle++
      model.working = false
      setFrame(null)
      return () => {active = false}
    }
    if ((!current && !model.ad) || (model.ad && !allowed.has('art:' + model.ad)) || model.highlight !== highlight) {
      if (!current) model.current = null
      if (model.ad && !allowed.has('art:' + model.ad)) model.ad = null
      advance(true)
    } else {
      const upcoming = nextPhoto(data.photos, model)
      if (upcoming) preload(upcoming.id)
    }
    return () => {active = false}
  }, [data, advance, preload])

  const slideSeconds = frame?.ad ? data?.event.adSeconds : data?.event.seconds
  const frameTurn = frame?.turn ?? frame?.id
  useEffect(() => {
    if (!slideSeconds || paused) return
    const interval = setInterval(() => advance(), slideSeconds * 1000)
    return () => clearInterval(interval)
  }, [slideSeconds, paused, frameTurn, advance])

  const previousFrame = useRef(null)
  useEffect(() => {
    const old = previousFrame.current
    previousFrame.current = frame
    if (!frame || !old || frame.ad || old.ad || frame === old) {
      setPrevious(null)
      return
    }
    setPrevious(old)
    const timer = setTimeout(() => setPrevious(null), 400)
    return () => clearTimeout(timer)
  }, [frame])

  useEffect(() => {
    if (!frame || !data) return
    const model = engine.current
    const upcoming = nextPhoto(data.photos, model)
    if (upcoming) preload(upcoming.id)
    const ads = data.assets.filter(asset => asset.kind === 'ad')
    if (ads.length) preload('art:' + ads[model.adIndex % ads.length].id)
    const protectedKeys = new Set([
      ...[frame, previous].flatMap(slide => slide?.tiles?.map(tile => tile.id) || []), upcoming?.id,
      ...data.assets.map(asset => 'art:' + asset.id),
    ])
    for (const [photo, url] of cache.current) {
      if (cache.current.size <= 28) break
      if (!protectedKeys.has(photo)) {
        cache.current.delete(photo)
        URL.revokeObjectURL(url)
      }
    }
  }, [frame, previous, data, preload])

  useEffect(() => {
    if (unauthorized) return
    function heartbeat() {
      if (!snapshot.current) return
      send(base(id) + '/screen', {
        media: activeSlide.current?.tiles?.map(tile => tile.id) || [],
        advertisement: activeSlide.current?.ad ? activeSlide.current.id : null,
      }).catch(() => {})
    }
    pulse.current = heartbeat
    const interval = setInterval(heartbeat, 4000)
    return () => {clearInterval(interval); pulse.current = null}
  }, [id, unauthorized])

  useEffect(() => {activeSlide.current = frame; pulse.current?.()}, [frame, data])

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
  const {event, photos, assets} = data
  const visible = frame && (frame.ad ? assets.some(asset => asset.id === frame.id) : frame.tiles.some(tile => photos.some(photo => photo.id === tile.id)))
  const showOld = previous && previous.tiles.some(tile => photos.some(photo => photo.id === tile.id))
  const frameUrl = assets.some(asset => asset.id === decorations.id) ? decorations.url : null
  return <main className="stage" ref={stage} tabIndex={-1} onPointerMove={reveal} onFocus={reveal}>
    {visible ? <>
      {showOld && <div className="screen-frame outgoing" aria-hidden="true">
        <OnScreen slide={previous} photos={photos} frameUrl={frameUrl} backdrop={event.backdrop} outgoing />
      </div>}
      <div className={'screen-frame ' + (showOld ? 'incoming' : '')} key={frame.turn ?? frame.id}>
        <OnScreen slide={frame} photos={photos} frameUrl={frameUrl} backdrop={event.backdrop} paused={paused} />
      </div>
      {event.open && event.qrPosition !== 'off' && <div className={'screen-corner-qr ' + event.qrPosition} style={{'--qr-size': event.qrSize + 'vmin'}}>
        <img src={base(id) + '/qr'} alt="QR Code para enviar fotos" />
        {event.qrLabel && <span>{event.qrLabel}</span>}
      </div>}
    </> : <div className="screen-opening"><Brand link={false} />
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
      <button className="button screen-button" disabled={photos.length < 2 && !frame?.ad} onClick={() => advance(true)}>
        <SkipForward size={18} aria-hidden="true" /><span>Próxima</span></button>
      <button className="button screen-button" onClick={toggleFull}>
        {full ? <Minimize size={18} aria-hidden="true" /> : <Maximize size={18} aria-hidden="true" />}<span>{full ? 'Sair da tela cheia' : 'Tela cheia'}</span>
      </button>
    </div>
  </main>
}

