'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Camera, ChevronRight, CircleAlert, Image, Link as LinkIcon, LockKeyhole, X } from 'lucide-react'
import { copyText, send } from '../lib/client'

export function Brand({link = true}) {
  const content = <><img src="/brand/tap.png" width="71" height="33" alt="Tap+" /><span>Momentos</span></>
  return link ? <Link className="brand" href="/" aria-label="Tap+ Momentos">{content}</Link>
    : <div className="brand">{content}</div>
}

export function Header({children, guest = false}) {
  return <header className="site-header"><div className="header-inner"><Brand link={!guest} />{children}</div></header>
}

export function Notice({children, error = false}) {
  if (!children) return null
  return <p className={'notice' + (error ? ' error' : '')} role={error ? 'alert' : 'status'}>
    {error && <CircleAlert size={17} aria-hidden="true" />}{children}
  </p>
}

export function Loading() {
  return <p className="loading" role="status"><span /> Carregando…</p>
}

export function Empty({title, children, icon: Icon = Image}) {
  return <div className="empty"><div className="empty-icon"><Icon size={27} aria-hidden="true" /></div>
    <h3>{title}</h3><p>{children}</p></div>
}

export function Modal({title, close, children, className = ''}) {
  const dialog = useRef(null)
  useEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])
  return <dialog ref={dialog} className={'modal ' + className} onCancel={event => {event.preventDefault(); close()}}
    aria-labelledby="dialog-title">
    <div className="modal-heading"><h2 id="dialog-title">{title}</h2>
      <button className="icon-button" aria-label="Fechar" onClick={close}><X size={20} /></button></div>
    {children}
  </dialog>
}

export function CopyButton({value, label = 'Copiar link'}) {
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  return <><button className="button secondary" type="button" onClick={async () => {
    try {await copyText(value); setMessage('Copiado!'); setError(false)}
    catch (cause) {setMessage(cause.message); setError(true)}
  }}><LinkIcon size={16} aria-hidden="true" />{label}</button><Notice error={error}>{message}</Notice></>
}

export function Login({url, event = false, demo = false, onLogin}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(data) {
    setBusy(true)
    setError('')
    try {await send(url, data); onLogin()}
    catch (cause) {setError(cause.message)}
    finally {setBusy(false)}
  }
  return <><Header guest={event} /><main className="login-layout">
    <div className="login-aside"><Camera size={42} aria-hidden="true" />
      <h2>O melhor da festa,<br />ao vivo no telão.</h2></div>
    <section className="login-panel"><div className="empty-icon"><LockKeyhole size={24} aria-hidden="true" /></div>
      <h1>{event ? 'Área do operador' : 'Seus eventos'}</h1>
      <p>{event ? 'Entre com a senha fornecida pelo organizador.' : 'Entre para organizar as fotos dos seus eventos.'}</p>
      <form onSubmit={e => {e.preventDefault(); submit({password: new FormData(e.currentTarget).get('password')})}}>
        <label htmlFor="password">Senha</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required maxLength={256} />
        <Notice error>{error}</Notice>
        <button className="button primary" disabled={busy}>Entrar <ChevronRight size={18} aria-hidden="true" /></button>
      </form>
      {demo && <button className="button secondary" disabled={busy} onClick={() => submit({demo: true})}>Abrir demonstração</button>}
    </section>
  </main></>
}

export function Status({open}) {
  return <span className={'status ' + (open ? 'open' : 'closed')}><i aria-hidden="true" />{open ? 'Envios abertos' : 'Envios encerrados'}</span>
}


