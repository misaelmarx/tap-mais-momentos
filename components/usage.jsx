'use client'

import { useEffect, useState } from 'react'
import { Activity, Database, HardDrive, Layers } from 'lucide-react'
import { api } from '../lib/client'
import { Loading, Modal, Notice } from './shared'

function bytes(value) {
  if (value === null) return 'Calculando…'
  const unit = value >= 2 ** 30 ? 'GB' : value >= 2 ** 20 ? 'MB' : 'KB'
  const divisor = {GB: 2 ** 30, MB: 2 ** 20, KB: 2 ** 10}[unit]
  return new Intl.NumberFormat('pt-BR', {maximumFractionDigits: 1}).format(value / divisor) + ' ' + unit
}

function percent(value) {
  return value === null ? 'Medindo…' : value + '%'
}

function Metric({label, value, detail, icon: Icon}) {
  return <div className="usage-metric">
    <span><Icon size={18} aria-hidden="true" />{label}</span>
    <strong>{value}</strong>{detail && <small>{detail}</small>}
  </div>
}

export function UsageDialog({close}) {
  const [usage, setUsage] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const load = () => api('/api/usage', {signal: controller.signal})
      .then(next => {setUsage(next); setError('')})
      .catch(cause => {if (!controller.signal.aborted) setError(cause.message)})
    load()
    const timer = setInterval(load, 15_000)
    return () => {controller.abort(); clearInterval(timer)}
  }, [])

  return <Modal title="Consumo da VPS" close={close} className="usage-modal">
    <Notice error>{error}</Notice>
    {!usage && !error && <Loading />}
    {usage && <div className="usage-content">
      <section aria-labelledby="usage-app">
        <h3 id="usage-app">Tap+ Momentos</h3>
        <div className="usage-grid">
          <Metric label="Disco do sistema" value={bytes(usage.app.installation === null ? null : usage.app.installation + usage.app.data)}
            detail={bytes(usage.app.data) + ' no banco e arquivos auxiliares'} icon={Database} />
          <Metric label="RAM do aplicativo" value={bytes(usage.app.memory)} icon={Layers} />
          <Metric label="CPU do aplicativo" value={percent(usage.app.cpu)} detail="100% equivale a um núcleo" icon={Activity} />
        </div>
      </section>
      <section aria-labelledby="usage-host">
        <h3 id="usage-host">VPS inteira</h3>
        <div className="usage-grid">
          <Metric label="Disco do volume" value={bytes(usage.host.storage)}
            detail={bytes(usage.host.storageFree) + ' disponíveis de ' + bytes(usage.host.storageTotal)} icon={HardDrive} />
          <Metric label="RAM total em uso" value={bytes(usage.host.memory)} detail={'de ' + bytes(usage.host.memoryTotal)} icon={Layers} />
          <Metric label="CPU total em uso" value={percent(usage.host.cpu)} icon={Activity} />
        </div>
      </section>
      <section aria-labelledby="usage-events">
        <h3 id="usage-events">Armazenamento por evento</h3>
        <p>Inclui fotos, quadros de boomerangs, miniaturas, molduras e anúncios. O espaço estrutural do banco entra no total do sistema.</p>
        <table className="usage-table"><thead><tr><th scope="col">Evento</th><th scope="col">Envios</th><th scope="col">Espaço</th></tr></thead>
          <tbody>{usage.events.map(event => <tr key={event.id}>
            <th scope="row"><a href={'/eventos/' + event.id}>{event.name}</a></th><td>{event.count}</td><td>{bytes(event.bytes)}</td>
          </tr>)}</tbody>
        </table>
        {usage.events.length === 0 && <p>Nenhum evento cadastrado.</p>}
      </section>
    </div>}
  </Modal>
}

