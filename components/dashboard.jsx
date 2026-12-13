'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Activity, CalendarDays, Image as ImageIcon, LogOut, Monitor, Plus, SlidersHorizontal } from 'lucide-react'
import { api, formatDate, localDate, send } from '../lib/client'
import { UsageDialog } from './usage'
import { covers } from '../lib/covers.mjs'
import { CopyButton, Empty, Header, Loading, Login, Modal, Notice, Status } from './shared'

function EventCover({id}) {
  return covers[id] ? <img className="cover-photo" src={covers[id]} alt="" /> :
    <div className="branded-cover" aria-hidden="true"><img src="/brand/tap-plus.svg" width="196" height="196" alt="" /></div>
}

function EventCard({event, featured = false}) {
  return <article className={featured ? 'featured' : 'event-card'}>
    <div className="cover"><EventCover id={event.id} /></div>
    <div className="event-content">
      {featured && <Status open={event.open} />}
      <div className="event-title"><h2>{event.name}</h2>{!featured && <Status open={event.open} />}</div>
      <div className="event-meta"><span><CalendarDays size={featured ? 22 : 17} aria-hidden="true" />{formatDate(event.date)}</span>
        {!featured && <span><ImageIcon size={17} aria-hidden="true" />{event.mode === 'auto' ? 'Automático' : 'Com aprovação'}</span>}</div>
      <div className="event-actions">
        <a className={featured ? 'button mint' : 'text-action'} href={'/eventos/' + event.id}>
          <SlidersHorizontal size={19} aria-hidden="true" /> Gerenciar evento
        </a>
        <a className={featured ? 'button outline-light' : 'text-action'} href={'/telao/' + event.id} target="_blank" rel="noopener">
          <Monitor size={20} aria-hidden="true" /> Abrir telão
        </a>
      </div>
    </div>
  </article>
}

function CreateEvent({close, onCreate}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const data = await send('/api/events', Object.fromEntries(new FormData(event.currentTarget)))
      setResult(data)
      onCreate()
    } catch (cause) {setError(cause.message)}
    finally {setBusy(false)}
  }

  return <Modal title={result ? 'Evento criado' : 'Criar evento'} close={close}>
    {result ? <div className="modal-stack">
      <p>Compartilhe o endereço do painel e a senha com o operador do evento.</p>
      <label htmlFor="operator-password">Senha do operador</label>
      <input id="operator-password" readOnly value={result.password} onFocus={event => event.target.select()} />
      <CopyButton value={window.location.origin + '/eventos/' + result.id + '\nSenha: ' + result.password} label="Copiar acesso do operador" />
      <a className="button primary" href={'/eventos/' + result.id}>Gerenciar evento</a>
    </div> : <form className="modal-stack" onSubmit={submit}>
      <label htmlFor="event-name">Nome do evento</label>
      <input id="event-name" autoFocus name="name" required maxLength={100} placeholder="Ex. Casamento da Laura e do Miguel" />
      <label htmlFor="event-date">Data</label>
      <input id="event-date" name="date" type="date" required defaultValue={localDate()} />
      <label htmlFor="event-mode">Recebimento de fotos</label>
      <select id="event-mode" name="mode" defaultValue="review"><option value="review">Com aprovação</option><option value="auto">Automático</option></select>
      <label htmlFor="event-password">Senha do operador <small>Opcional</small></label>
      <input id="event-password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={256}
        placeholder="Deixe em branco para gerar automaticamente" />
      <Notice error>{error}</Notice>
      <button className="button primary" disabled={busy}>{busy ? 'Criando…' : 'Criar evento'}</button>
    </form>}
  </Modal>
}

export function Dashboard() {
  const [session, setSession] = useState(null)
  const [events, setEvents] = useState(null)
  const [error, setError] = useState('')
  const [create, setCreate] = useState(false)
  const [usage, setUsage] = useState(false)

  async function refresh() {
    const current = await api('/api/session')
    setSession(current)
    if (current.admin) setEvents(await api('/api/events'))
    else setEvents(null)
    setError('')
  }

  useEffect(() => {
    refresh().catch(cause => setError(cause.message))
  }, [])

  if (!session) return <><Header /><main className="container">
    {error ? <><Notice error>{error}</Notice><button className="button secondary" onClick={() => location.reload()}>Tentar novamente</button></> : <Loading />}
  </main></>
  if (!session.admin) return <Login url="/api/session" demo={session.demo} onLogin={() => refresh().catch(cause => setError(cause.message))} />
  const featured = events?.find(event => event.open) || events?.[0]
  const rest = events?.filter(event => event.id !== featured?.id)

  return <><Header>
    <Link className="nav-active" href="/" aria-current="page"><CalendarDays size={20} aria-hidden="true" />Eventos</Link>
    <button className="text-action logout" onClick={async () => {
      try {await api('/api/session', {method: 'DELETE'}); await refresh()}
      catch (cause) {setError(cause.message)}
    }}><LogOut size={18} aria-hidden="true" />Sair</button>
  </Header><main className="container dashboard">
    <div className="page-heading"><div><h1>Seus eventos</h1><p>Gerencie os envios e a exibição das fotos no telão.</p></div>
      <div className="dashboard-actions">
        <button className="button secondary large" onClick={() => setUsage(true)}><Activity size={20} aria-hidden="true" />Consumo da VPS</button>
        <button className="button primary large" onClick={() => setCreate(true)}><Plus size={23} aria-hidden="true" />Criar evento</button>
      </div>
    </div>
    <Notice error>{error}</Notice>
    {!events && !error && <Loading />}
    {featured && <EventCard event={featured} featured />}
    {rest?.length > 0 && <section className="all-events" aria-labelledby="all-title"><h2 id="all-title">Todos os eventos</h2>
      <div className="event-grid">{rest.map(event => <EventCard key={event.id} event={event} />)}</div></section>}
    {events?.length === 0 && <Empty title="Crie seu primeiro evento" icon={CalendarDays}>O QR Code dos convidados e o link do telão estarão disponíveis no painel do evento.</Empty>}
  </main>{usage && <UsageDialog close={() => setUsage(false)} />}{create && <CreateEvent close={() => setCreate(false)} onCreate={() => refresh().catch(cause => setError(cause.message))} />}</>
}
