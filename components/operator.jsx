'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, CalendarDays, Check, Download, ExternalLink, KeyRound, Monitor, QrCode, RotateCcw, Settings, X } from 'lucide-react'
import { api, base, formatDate, photoSrc, send } from '../lib/client'
import { CopyButton, Empty, Header, Loading, Login, Modal, Notice, Status } from './shared'

const filters = [
  {id: 'pending', label: 'Aguardando', empty: 'Nenhuma foto aguardando aprovação', note: 'As próximas fotos enviadas para revisão aparecem aqui.'},
  {id: 'visible', label: 'No telão', empty: 'Nenhuma foto no loop', note: 'As fotos liberadas para o telão aparecem aqui.'},
  {id: 'removed', label: 'Retiradas', empty: 'Nenhuma foto retirada', note: 'As fotos retiradas ou recusadas ficam disponíveis para restauração.'},
]

function QRDialog({id, data, close}) {
  return <Modal title="QR Code dos convidados" close={close} className="qr-modal">
    <p>Imprima ou compartilhe para receber fotos deste evento.</p>
    <img className="qr-image" src={base(id) + '/qr'} alt={'QR Code para enviar fotos para ' + data.event.name} width="220" height="220" />
    <label htmlFor="guest-url">Link de envio</label>
    <input id="guest-url" value={data.guestUrl} readOnly onFocus={event => event.target.select()} />
    <div className="dialog-actions">
      <CopyButton value={data.guestUrl} />
      <a href={base(id) + '/qr'} className="button primary" download={'qr-' + id + '.png'}><Download size={17} aria-hidden="true" /> Baixar QR Code</a>
    </div>
    <a className="text-action" href={data.guestUrl} target="_blank" rel="noopener"><ExternalLink size={16} aria-hidden="true" /> Abrir página de envio</a>
  </Modal>
}

function SettingsDialog({event, close, change}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(formEvent) {
    formEvent.preventDefault()
    const form = new FormData(formEvent.currentTarget)
    setBusy(true)
    setError('')
    try {
      await change('/settings', {...Object.fromEntries(form), seconds: Number(form.get('seconds')), open: form.has('open')})
      close()
    } catch (cause) {setError(cause.message)}
    finally {setBusy(false)}
  }
  return <Modal title="Configurações do evento" close={close}>
    <form className="modal-stack" onSubmit={save}>
      <label htmlFor="mode">Recebimento de fotos</label>
      <select id="mode" name="mode" defaultValue={event.mode}><option value="review">Com aprovação</option><option value="auto">Automático</option></select>
      <small>Uma mudança de modo se aplica aos próximos envios.</small>
      <label htmlFor="backdrop">Fundo do telão</label>
      <select id="backdrop" name="backdrop" defaultValue={event.backdrop}><option value="dark">Escuro liso</option><option value="blur">Foto desfocada</option></select>
      <label htmlFor="seconds">Tempo de cada foto</label>
      <select id="seconds" name="seconds" defaultValue={event.seconds}>{[3,4,5,6,8,10,12,15].map(sec => <option key={sec} value={sec}>{sec} segundos</option>)}</select>
      <label className="switch-line"><input name="open" type="checkbox" defaultChecked={event.open} /> Aceitar novos envios</label>
      <Notice error>{error}</Notice><button className="button primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar configurações'}</button>
    </form>
  </Modal>
}

function AccessDialog({id, close}) {
  const [password, setPassword] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <Modal title="Acesso do operador" close={close}>
    <div className="modal-stack">
      {!password ? <><p>Gerar uma nova senha encerra as sessões dos operadores deste evento, inclusive as exibições abertas por eles.</p>
        <button className="button primary" disabled={busy} onClick={async () => {
          setBusy(true)
          try {setPassword((await send(base(id) + '/operator', {})).password); setError('')}
          catch (cause) {setError(cause.message)}
          finally {setBusy(false)}
        }}>Gerar nova senha</button></> : <>
        <label htmlFor="new-password">Nova senha</label><input id="new-password" value={password} readOnly onFocus={event => event.target.select()} />
        <CopyButton value={window.location.href + '\nSenha: ' + password} label="Copiar acesso do operador" />
      </>}
      <Notice error>{error}</Notice>
    </div>
  </Modal>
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

  if (unauthorized) return <Login event url={base(id) + '/login'} onLogin={refresh} />
  if (!data) return <><Header /><main className="container">{loadError ? <><Notice error>{loadError}</Notice>
    <button className="button secondary" onClick={refresh}>Tentar novamente</button></> : <Loading />}</main></>

  const {event, photos, live} = data
  const status = filter || (event.mode === 'review' ? 'pending' : 'visible')
  const activeFilter = filters.find(item => item.id === status)
  const filtered = photos.filter(photo => photo.status === status)
  const onAir = live && photos.find(photo => photo.id === live.photo_id && photo.status === 'visible')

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
          <div className="air-preview">{onAir ? <img alt="Foto no ar" src={photoSrc(id, onAir.id)} /> :
            <div><Monitor size={30} aria-hidden="true" /><p>{live ? 'Abertura do evento' : 'Telão desconectado'}</p></div>}</div>
          {onAir && <button className="button outline-light" disabled={!!busy} onClick={() => moderate(onAir.id, 'removed')}>
            <X size={19} aria-hidden="true" /> Retirar do telão
          </button>}
        </section>
        <div className="operator-tools">
          <button className="text-action" onClick={() => setDialog('settings')}><Settings size={18} aria-hidden="true" /> Configurações</button>
          {data.admin && <>
            <a className="text-action" href={base(id) + '/archive'}><Download size={18} aria-hidden="true" /> Baixar acervo</a>
            <button className="text-action" onClick={() => setDialog('access')}><KeyRound size={18} aria-hidden="true" /> Acesso do operador</button>
          </>}
        </div>
      </aside>
      <section className="queue" aria-labelledby="photos-title">
        <h2 id="photos-title">Fotos do evento</h2>
        <div className="filters" role="group" aria-label="Filtrar fotos">{filters.map(option => <button key={option.id}
          aria-pressed={status === option.id} onClick={() => {setFilter(option.id); setPage(1)}}>
          {option.label} <span>{photos.filter(photo => photo.status === option.id).length}</span>
        </button>)}</div>
        {!filtered.length && <Empty title={activeFilter.empty}>{activeFilter.note}</Empty>}
        <div className="photo-grid">{filtered.slice(0, page * 24).map((photo, index) => <article className="photo-card" key={photo.id}>
          <button className="photo-preview" aria-label={'Ampliar foto ' + (index + 1)} onClick={() => setDialog({photo: photo.id})}>
            <img src={photoSrc(id, photo.id)} loading="lazy" alt="" />
          </button>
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
  {dialog?.photo && <Modal title="Foto do evento" close={() => setDialog(null)} className="photo-modal">
    <img src={photoSrc(id, dialog.photo, 'full')} alt="Foto ampliada do evento" />
  </Modal>}
  </>
}

