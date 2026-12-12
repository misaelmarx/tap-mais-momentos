export const base = id => '/api/events/' + id
export const photoSrc = (id, photo, variant = 'thumb') => base(id) + '/photo/' + photo + '/' + variant

export async function api(path, options = {}) {
  const response = await fetch(path, {cache: 'no-store', ...options})
  if (response.status === 204) return null
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(data?.error || 'A conexão falhou. Tente novamente.')
    error.status = response.status
    throw error
  }
  return data
}

export const send = (url, data, method = 'POST') => api(url, {
  method,
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify(data),
})

export const formatDate = date => new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
}).format(new Date(date + 'T12:00:00Z'))

export const localDate = () => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date())

export function uploadKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(18)), value => value.toString(16).padStart(2, '0')).join('')
}

export async function copyText(value) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(value)
  const field = document.createElement('textarea')
  field.value = value
  field.className = 'sr-only'
  document.body.append(field)
  field.select()
  const copied = document.execCommand('copy')
  field.remove()
  if (!copied) throw new Error('Selecione o texto e copie manualmente.')
}

