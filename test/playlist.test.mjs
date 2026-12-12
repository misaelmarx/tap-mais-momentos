import test from 'node:test'
import assert from 'node:assert/strict'
import { nextPhoto } from '../lib/playlist.mjs'

const make = (id, published) => ({id, published})

test('intercala fotos novas com o acervo e continua a rotação', () => {
  const photos = [make('new', 5), make('b', 2), make('a', 1)]
  const shown = new Map([['a',1],['b',2]])
  assert.deepEqual(nextPhoto(photos, {current:'a', normal:'a', shown, preferNew:true}), {id:'new', fresh:true})
  assert.deepEqual(nextPhoto(photos, {current:'new', normal:'a', shown, preferNew:false}), {id:'b', fresh:false})
})

test('ignora fotos fora do loop e evita repetir a atual quando há alternativa', () => {
  const photos = [make('b', 2), make('a', 1)]
  const shown = new Map([['a',1]])
  assert.equal(nextPhoto(photos, {current:'a', normal:'a', shown, preferNew:true, skip:new Set(['b'])}), null)
  assert.deepEqual(nextPhoto(photos, {current:'b', normal:'b', shown, preferNew:true}), {id:'a', fresh:false})
})

