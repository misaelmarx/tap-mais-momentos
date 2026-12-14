'use client'

import { useState } from 'react'
import { Trash2, Upload } from 'lucide-react'
import { api, base, send } from '../lib/client'
import { CopyButton, Modal, Notice } from './shared'

export function CornerOptions() {
  return <>
    <option value="top-left">Superior esquerdo</option>
    <option value="top-right">Superior direito</option>
    <option value="bottom-left">Inferior esquerdo</option>
    <option value="bottom-right">Inferior direito</option>
  </>
}

export function SettingsDialog({event, close, change}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(formEvent) {
    formEvent.preventDefault()
    const form = new FormData(formEvent.currentTarget)
    setBusy(true)
    setError('')
    try {
      if (form.get('name').trim() === event.name) form.delete('name')
      await change('/settings', {
        ...Object.fromEntries(form), open: form.has('open'),
        seconds: Number(form.get('seconds')), qrSize: Number(form.get('qrSize')),
        adEvery: Number(form.get('adEvery')), adSeconds: Number(form.get('adSeconds')),
        challenges: form.get('challenges').split(/\r?\n/).map(line => line.trim()).filter(Boolean),
      })
      close()
    } catch (cause) {setError(cause.message)}
    finally {setBusy(false)}
  }

  return <Modal title="Configurações do evento" close={close}>
    <form className="modal-stack" onSubmit={save}>
      <label htmlFor="edit-event-name">Nome do evento</label>
      <input id="edit-event-name" name="name" required maxLength={100} defaultValue={event.name} aria-describedby="rename-note" />
      <small id="rename-note">Ao mudar o nome, o link e o QR Code continuam válidos.</small>
      <fieldset className="settings-section">
        <legend>Recebimento</legend>
        <label htmlFor="mode">Modo de aprovação</label>
        <select id="mode" name="mode" defaultValue={event.mode}><option value="review">Com aprovação</option><option value="auto">Automático</option></select>
        <small>O modo selecionado se aplica aos próximos envios, inclusive mensagens.</small>
        <label className="switch-line"><input name="open" type="checkbox" defaultChecked={event.open} /> Aceitar novos envios</label>
      </fieldset>
      <fieldset className="settings-section">
        <legend>Telão</legend>
        <label htmlFor="layout">Modo de exibição</label>
        <select id="layout" name="layout" defaultValue={event.layout}>
          <option value="single">Uma foto</option><option value="pair">Duas lado a lado</option>
          <option value="grid">Mosaico de até quatro</option><option value="auto">Mosaico automático</option>
        </select>
        <div className="field-pair">
          <div><label htmlFor="backdrop">Fundo</label>
            <select id="backdrop" name="backdrop" defaultValue={event.backdrop}><option value="dark">Escuro liso</option><option value="blur">Foto desfocada</option></select></div>
          <div><label htmlFor="seconds">Tempo da exibição</label>
            <select id="seconds" name="seconds" defaultValue={event.seconds}>{[3,4,5,6,8,10,12,15].map(sec => <option key={sec} value={sec}>{sec} segundos</option>)}</select></div>
        </div>
        <div className="field-pair">
          <div><label htmlFor="qr-position">QR durante o loop</label>
            <select id="qr-position" name="qrPosition" defaultValue={event.qrPosition}>
              <option value="off">Só na abertura</option><CornerOptions />
            </select></div>
          <div><label htmlFor="qr-size">Tamanho do QR</label>
            <select id="qr-size" name="qrSize" defaultValue={event.qrSize}>
              <option value={10}>Pequeno</option><option value={14}>Médio</option><option value={18}>Grande</option><option value={22}>Extra grande</option>
            </select></div>
        </div>
        <label htmlFor="qr-label">Texto do QR Code</label><input id="qr-label" name="qrLabel" maxLength={42} defaultValue={event.qrLabel} />
      </fieldset>
      <fieldset className="settings-section">
        <legend>Desafios fotográficos</legend>
        <label htmlFor="challenges">Desafios visíveis aos convidados</label>
        <textarea id="challenges" name="challenges" rows={3} maxLength={605} defaultValue={event.challenges.join('\n')}
          placeholder="Faça uma selfie com os anfitriões" aria-describedby="challenge-help" />
        <small id="challenge-help">Até seis desafios. Escreva um por linha, com até 100 caracteres.</small>
      </fieldset>
      <fieldset className="settings-section">
        <legend>Publicidade</legend>
        <div className="field-pair">
          <div><label htmlFor="ad-every">Anúncio a cada</label>
            <input id="ad-every" name="adEvery" type="number" min={1} max={50} required defaultValue={event.adEvery} />
            <small>Telas de convidados</small></div>
          <div><label htmlFor="ad-seconds">Tempo do anúncio</label>
            <select id="ad-seconds" name="adSeconds" defaultValue={event.adSeconds}>{[3,5,8,10,15].map(sec => <option key={sec} value={sec}>{sec} segundos</option>)}</select></div>
        </div>
      </fieldset>
      <Notice error>{error}</Notice><button className="button primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar configurações'}</button>
    </form>
  </Modal>
}

export function ArtworkDialog({id, kind, assets, close, refresh}) {
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const list = assets.filter(asset => asset.kind === kind)
  const frame = kind === 'frame'

  async function submit(event) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const file = fields.get('file')
    if (!file?.size) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api(base(id) + '/art/' + kind, {
        method: 'POST', body: file, headers: {'Content-Type': 'application/octet-stream', 'x-caption': encodeURIComponent(fields.get('title') || '')},
      })
      await refresh()
      form.reset()
      setMessage(frame ? 'Moldura aplicada ao telão.' : 'Publicidade adicionada à programação.')
    } catch (cause) {setError(cause.message)}
    finally {setBusy(false)}
  }

  async function remove(asset) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api(base(id) + '/art/' + asset.id, {method: 'DELETE'})
      await refresh()
      setMessage(frame ? 'Moldura removida.' : 'Publicidade removida.')
    } catch (cause) {setError(cause.message)}
    finally {setBusy(false)}
  }

  return <Modal title={frame ? 'Moldura personalizada' : 'Inserções publicitárias'} close={close}>
    <form className="modal-stack" onSubmit={submit}>
      <p>{frame ? 'Use PNG ou WebP transparente, de preferência na proporção do telão. O envio substitui a moldura atual.' :
        'Adicione até oito anúncios em imagem. Configure o intervalo no painel do evento.'}</p>
      {!frame && <><label htmlFor="asset-label">Nome do anúncio</label><input id="asset-label" name="title" maxLength={64} /></>}
      <label htmlFor="asset-upload">{frame ? 'Arquivo da moldura' : 'Imagem do anúncio'}</label>
      <input id="asset-upload" name="file" type="file" required accept={frame ? 'image/png,image/webp' : 'image/jpeg,image/png,image/webp,image/avif'} />
      <small>Até 6 MB por arquivo.</small>
      <button className="button primary" disabled={busy}><Upload size={17} aria-hidden="true" />{busy ? 'Aguarde…' : frame ? 'Aplicar moldura' : 'Adicionar anúncio'}</button>
    </form>
    <Notice error>{error}</Notice><Notice>{message}</Notice>
    {list.length > 0 && <ul className="asset-list">{list.map(asset => <li key={asset.id}>
      <img src={base(id) + '/art/' + asset.id} alt="" />
      <span>{asset.label}</span>
      <button className="icon-button" type="button" aria-label={'Remover ' + asset.label} disabled={busy} onClick={() => remove(asset)}><Trash2 size={17} /></button>
    </li>)}</ul>}
  </Modal>
}

export function AccessDialog({id, close}) {
  const [password, setPassword] = useState('')
  const [saved, setSaved] = useState(false)
  const [visible, setVisible] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await send(base(id) + '/operator', {password})
      setSaved(true)
    } catch (cause) {setError(cause.message)}
    finally {setBusy(false)}
  }

  return <Modal title="Acesso do operador" close={close}>
    {saved ? <div className="modal-stack">
      <Notice>Nova senha salva.</Notice>
      <CopyButton value={window.location.href + '\nSenha: ' + password} label="Copiar acesso do operador" />
    </div> : <form className="modal-stack" onSubmit={save}>
      <p>Salvar a nova senha encerra as sessões do operador. Os telões abertos por ele precisarão entrar novamente.</p>
      <label htmlFor="new-password">Nova senha do operador</label>
      <input id="new-password" name="password" type={visible ? 'text' : 'password'} value={password}
        onChange={event => setPassword(event.target.value)} minLength={8} maxLength={256} required autoComplete="new-password" />
      <label className="switch-line"><input type="checkbox" checked={visible} onChange={event => setVisible(event.target.checked)} /> Mostrar senha</label>
      <Notice error>{error}</Notice>
      <button className="button primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar nova senha'}</button>
    </form>}
  </Modal>
}

