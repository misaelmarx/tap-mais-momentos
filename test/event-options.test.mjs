import assert from 'node:assert/strict'
import test from 'node:test'
import { eventOptions, readBoomerang } from '../lib/event-options.mjs'

test('valida os limites de resolução, duração e formato do boomerang', () => {
  assert.deepEqual(readBoomerang('480,320,30'), {width: 480, height: 320, frames: 30})
  for (const invalid of ['481,320,30', '480,320,31', '480,320,2', '480,320,03,1', null]) {
    assert.equal(readBoomerang(invalid), null)
  }
})

test('valida configurações do telão e normaliza a lista de desafios', () => {
  const options = {layout: 'auto', qrPosition: 'bottom-right', qrSize: 14, qrLabel: ' Envie uma foto ',
    adEvery: 8, adSeconds: 5, challenges: [' Foto com a equipe ', 'Foto com a equipe']}
  assert.deepEqual(eventOptions(options).challenges, ['Foto com a equipe'])
  assert.equal(eventOptions({...options, layout: 'unknown'}), null)
  assert.equal(eventOptions({...options, adEvery: 0}), null)
})

