'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, CalendarDays, Check, Download, ExternalLink, KeyRound, Monitor, QrCode, RotateCcw, Settings, Star, Frame, PanelsTopLeft, Repeat2, X } from 'lucide-react'
import { api, base, formatDate, photoSrc, send } from '../lib/client'
import { readBoomerang } from '../lib/event-options.mjs'
import { AccessDialog, ArtworkDialog, CornerOptions, SettingsDialog } from './event-settings'
import { Boomerang } from './boomerang'
import { CopyButton, Empty, Header, Loading, Login, Modal, Notice, Status } from './shared'

const filters = [
  {id: 'pending', label: 'Aguardando', empty: 'Nenhuma foto aguardando aprovação', note: 'As próximas fotos enviadas para revisão aparecem aqui.'},
  {id: 'visible', label: 'No telão', empty: 'Nenhuma foto no loop', note: 'As fotos liberadas para o telão aparecem aqui.'},
  {id: 'removed', label: 'Retiradas', empty: 'Nenhuma foto retirada', note: 'As fotos retiradas ou recusadas ficam disponíveis para restauração.'},
]

function QRDialog({id, data, close}) {
  const {guestUrl, event: {name}} = data
  const [poster, setPoster] = useState(null)
  const [attempt, retry] = useState(0)

  useEffect(() => {
    let active = true
    let src
    import('../lib/guest-poster').then(module => module.guestPoster(name, guestUrl)).then(blob => {
      if (!active) return
      src = URL.createObjectURL(blob)
      setPoster({name, guestUrl, src})
    }).catch(() => {if (active) setPoster({name, guestUrl, error: true})})
    return () => {active = false; if (src) URL.revokeObjectURL(src)}
  }, [name, guestUrl, attempt])

  const current = poster?.name === name && poster.guestUrl === guestUrl ? poster : null
  const filename = name.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 65) || id
  return <Modal title="QR Code dos convidados" close={close} className="qr-modal">
    <div className="poster-layout">
      <div className="poster-preview">
        {current?.src ? <img src={current.src} width="300" height="400" alt={'Cartaz de ' + name + ' com o QR Code para enviar fotos'} />
          : current?.error ? <div><Notice error>Não foi possível gerar a arte.</Notice>
            <button className="text-action" onClick={() => {setPoster(null); retry(n => n + 1)}}>Tentar novamente</button></div>
          : <Loading />}
      </div>
      <div className="poster-tools">
        <h3>Arte para impressão</h3>
        <small>PNG · 3:4 · 2400 × 3200 px</small>
        {current?.src ? <a href={current.src} className="button primary" download={'Tap-Momentos-' + filename + '.png'}>
          <Download size={18} aria-hidden="true" /> Baixar arte</a>
          : <button className="button primary" disabled>Baixar arte</button>}
        <a href={base(id) + '/qr'} className="button secondary" download={'qr-' + id + '.png'}><QrCode size={18} aria-hidden="true" /> Baixar só o QR Code</a>
        <label htmlFor="guest-url">Link de envio</label>
        <input id="guest-url" value={guestUrl} readOnly onFocus={event => event.target.select()} />
        <CopyButton value={guestUrl} />
        <a className="text-action" href={guestUrl} target="_blank" rel="noopener"><ExternalLink size={16} aria-hidden="true" /> Abrir página de envio</a>
      </div>
    </div>
  </Modal>
}

function LiveQR({event, change}) {
  const [lastCorner, setLastCorner] = useState('bottom-right')
  const [pending, setPending] = useState(null)
  const [error, setError] = useState('')
  const position = pending ?? event.qrPosition
  const enabled = position !== 'off'

  async function update(next) {
    if (!next || pending) return
    if (next === 'off') setLastCorner(position)
    setError('')
    setPending(next)
    try {await change('/qr-position', {position: next})}
    catch (cause) {setError(cause.message)}
    finally {setPending(null)}
  }

  return <div className="live-qr">
    <button type="button" role="switch" aria-checked={enabled} disabled={!!pending}
      onClick={() => update(enabled ? 'off' : lastCorner)}>
      <QrCode size={19} aria-hidden="true" /> QR Code no telão <span aria-hidden="true" />
    </button>
    {enabled && <select aria-label="Posição do QR Code no telão" value={position}
      disabled={!!pending} onChange={e => update(e.target.value)}><CornerOptions /></select>}
    <small role="status">{pending ? 'Salvando…' : !event.open ? 'QR oculto enquanto os envios estiverem encerrados.' :
      enabled ? 'Visível na abertura e durante as fotos.' : 'Visível só na abertura.'}</small>
    <Notice error>{error}</Notice>
  </div>
}

export function Operator({id}) {
  const [data, setData] = useState(null)
  const [unauthorized, setUnauthorized] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [message, setMessage] = useState('')
  const [filter, setFilter] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [busy, setBusy] = useState(null)
  const [page, setPage] = useState(1)
  const sequence = useRef(0)
  const refresh = useCallback(async () => {
    const seq = ++sequence.current
    try {
      const next = await api(base(id))
      if (seq !== sequence.current) return
      setData(next)
      setUnauthorized(false)
      setLoadError('')
    } catch (cause) {
      if (seq !== sequence.current) return
      setUnauthorized(cause.status === 401)
      setLoadError(cause.message)
      if (cause.status === 401) setData(null)
    }
  }, [id])

  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, 2400)
    return () => {clearInterval(timer)}
  }, [refresh])

  async function change(path, input) {
    await send(base(id) + path, input, 'PATCH')
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('tap-event-' + id)
      channel.postMessage('refresh')
      channel.close()
    }
    await refresh()
  }

  async function moderate(photo, status) {
    setBusy(photo)
    setActionError('')
    setMessage('')
    try {
      await change('/photo/' + photo, {status})
      setMessage(status === 'visible' ? 'Foto liberada para o telão.' : 'Foto retirada do loop.')
    } catch (cause) {setActionError(cause.message)}
    finally {setBusy(null)}
  }

  async function highlight(photo) {
    setBusy(photo || 'highlight')
    setActionError('')
    setMessage('')
    try {
      await change('/highlight', {photo})
      setMessage(photo ? 'Destaque enviado ao telão.' : 'Volta ao loop enviada ao telão.')
    } catch (cause) {setActionError(cause.message)}
    finally {setBusy(null)}
  }

  if (unauthorized) return <Login event url={base(id) + '/login'} onLogin={refresh} />
  if (!data) return <><Header /><main className="container">{loadError ? <><Notice error>{loadError}</Notice>
    <button className="button secondary" onClick={refresh}>Tentar novamente</button></> : <Loading />}</main></>

  const {event, photos, live, assets} = data
  const expanded = photos.find(photo => photo.id === dialog?.photo)
  const status = filter || (event.mode === 'review' ? 'pending' : 'visible')
  const activeFilter = filters.find(item => item.id === status)
  const filtered = photos.filter(photo => photo.status === status)
  const onAirIds = live?.media?.length ? live.media : live?.photo_id ? [live.photo_id] : []
  const onAir = onAirIds.map(id => photos.find(photo => photo.id === id && photo.status === 'visible')).filter(Boolean)

  return <><Header guest={!data.admin}>
    {!data.admin && <button className="text-action logout" onClick={async () => {
      try {await api(base(id) + '/logout', {method: 'DELETE'}); await refresh()}
      catch (cause) {setActionError(cause.message)}
    }}>Sair</button>}
  </Header><main className="container operator">
    {data.admin && <Link className="text-action back-link" href="/"><ArrowLeft size={17} aria-hidden="true" /> Voltar para Eventos</Link>}
    <div className="operator-heading">
      <div><h1>{event.name}</h1><div className="event-meta"><span><CalendarDays size={17} aria-hidden="true" />{formatDate(event.date)}</span>
        <Status open={event.open} /><span>{event.mode === 'auto' ? 'Automático' : 'Com aprovação'}</span></div></div>
      <div className="heading-tools">
        <button className="button secondary" onClick={() => setDialog('qr')}><QrCode size={19} aria-hidden="true" /> QR Code</button>
        <a className="button primary" href={'/telao/' + id} target="_blank" rel="noopener"><Monitor size={20} aria-hidden="true" /> Abrir telão</a>
      </div>
    </div>
    <Notice error>{loadError || actionError}</Notice><Notice>{message}</Notice>
    <div className="operator-grid">
      <aside className="operator-rail">
        <section className="on-air" aria-labelledby="live-title">
          <h2 id="live-title"><i className={live ? 'online' : ''} aria-hidden="true" />Agora no telão</h2>
          {onAir.length ? <div className={'live-items' + (onAir.length > 1 ? ' live-grid' : '')}>{onAir.map((photo, index) => (
            <div key={photo.id}>
              <div className="air-preview"><img alt="Foto no ar" src={photoSrc(id, photo.id)} /></div>
              <button className="button outline-light" disabled={!!busy}
                aria-label={onAir.length > 1 ? 'Retirar item ' + (index + 1) + ' do telão' : undefined}
                onClick={() => moderate(photo.id, 'removed')}>
                <X size={17} aria-hidden="true" /> Retirar do telão
              </button>
            </div>
          ))}</div> : <div className="air-preview">
            <div><Monitor size={30} aria-hidden="true" /><p>{live?.ad ? 'Publicidade no ar' : live ? 'Abertura do evento' : 'Telão desconectado'}</p></div>
          </div>}
          {event.highlight && <button className="button mint" disabled={!!busy} onClick={() => highlight(null)}>Voltar ao loop</button>}
          <LiveQR event={event} change={change} />
        </section>
        <div className="operator-tools">
          <button className="text-action" onClick={() => setDialog('settings')}><Settings size={18} aria-hidden="true" /> Configurações</button>
          <button className="text-action" onClick={() => setDialog('frame')}><Frame size={18} aria-hidden="true" /> Moldura</button>
          <button className="text-action" onClick={() => setDialog('ad')}><PanelsTopLeft size={18} aria-hidden="true" /> Publicidade</button>
          {data.admin && <>
            <a className="text-action" href={base(id) + '/archive'}><Download size={18} aria-hidden="true" /> Baixar acervo</a>
            <button className="text-action" onClick={() => setDialog('access')}><KeyRound size={18} aria-hidden="true" /> Acesso do operador</button>
          </>}
        </div>
      </aside>
      <section className="queue" aria-labelledby="photos-title">
        <h2 id="photos-title">Envios do evento</h2>
        <div className="filters" role="group" aria-label="Filtrar fotos">{filters.map(option => <button key={option.id}
          aria-pressed={status === option.id} onClick={() => {setFilter(option.id); setPage(1)}}>
          {option.label} <span>{photos.filter(photo => photo.status === option.id).length}</span>
        </button>)}</div>
        {!filtered.length && <Empty title={activeFilter.empty}>{activeFilter.note}</Empty>}
        <div className="photo-grid">{filtered.slice(0, page * 24).map((photo, index) => <article className="photo-card" key={photo.id}>
          <button className="photo-preview" aria-label={'Ampliar foto ' + (index + 1)} onClick={() => setDialog({photo: photo.id})}>
            <img src={photoSrc(id, photo.id)} loading="lazy" alt="" />
            {photo.kind === 'boomerang' && <span className="media-badge"><Repeat2 size={13} aria-hidden="true" /> Boomerang</span>}
          </button>
          {(photo.caption || photo.challenge) && <div className="moderation-caption">
            {photo.challenge && <small>{photo.challenge}</small>}
            {photo.caption && <p>{photo.caption}</p>}
          </div>}
          {status === 'visible' && <button className="text-action spotlight" disabled={!!busy} aria-pressed={event.highlight === photo.id}
            onClick={() => highlight(event.highlight === photo.id ? null : photo.id)}>
            <Star size={16} aria-hidden="true" />{event.highlight === photo.id ? 'Em destaque' : 'Destacar'}
          </button>}
          <div className="photo-actions">
            {status !== 'visible' && <button className="button mint" disabled={!!busy} onClick={() => moderate(photo.id, 'visible')}>
              {status === 'pending' ? <Check size={16} aria-hidden="true" /> : <RotateCcw size={16} aria-hidden="true" />}
              {status === 'pending' ? 'Aprovar' : 'Restaurar'}</button>}
            {status !== 'removed' && <button className={'button secondary ' + (status === 'pending' ? 'photo-reject' : '')}
              aria-label={status === 'pending' ? 'Recusar foto ' + (index + 1) : undefined} disabled={!!busy}
              onClick={() => moderate(photo.id, 'removed')}><X size={17} aria-hidden="true" />{status === 'visible' ? 'Retirar do telão' : ''}</button>}
          </div>
        </article>)}</div>
        {filtered.length > page * 24 && <button className="button secondary more" onClick={() => setPage(page + 1)}>Carregar mais fotos</button>}
      </section>
    </div>
  </main>
  {dialog === 'qr' && <QRDialog id={id} data={data} close={() => setDialog(null)} />}
  {dialog === 'settings' && <SettingsDialog event={event} change={change} close={() => setDialog(null)} />}
  {dialog === 'access' && <AccessDialog id={id} close={() => setDialog(null)} />}
  {['frame', 'ad'].includes(dialog) && <ArtworkDialog id={id} kind={dialog} assets={assets} close={() => setDialog(null)} refresh={refresh} />}
  {expanded && <Modal title={expanded.kind === 'boomerang' ? 'Boomerang do evento' : 'Foto do evento'} close={() => setDialog(null)} className="photo-modal">
    {expanded.kind === 'boomerang'
      ? <Boomerang src={photoSrc(id, expanded.id, 'full')} frames={readBoomerang(expanded.frames)} className="guest-preview" />
      : <img src={photoSrc(id, expanded.id, 'full')} alt="Foto ampliada do evento" />}
    {expanded.caption && <p className="moderation-caption">{expanded.caption}</p>}
  </Modal>}
  </>
}

