import { useEffect, useRef, useState } from 'react'
import { SwitchCamera, Circle } from 'lucide-react'
import { captureFrames, compressFrames } from '../lib/boomerang'
import { Modal, Notice } from './shared'

function stop(video) {
  video.srcObject?.getTracks().forEach(track => track.stop())
  video.pause()
  video.srcObject = null
}

export function Recorder({file, done, close, gallery}) {
  const player = useRef(null)
  const action = useRef(null)
  const [side, setSide] = useState('user')
  const [attempt, retry] = useState(0)
  const [phase, setPhase] = useState('opening')
  const [percent, setPercent] = useState(0)
  const [error, setError] = useState('')

  useEffect(() => {
    const video = player.current
    const url = file && URL.createObjectURL(file)
    const controller = new AbortController()
    const {signal} = controller
    let timer
    let capturing = false

    function release() {
      clearTimeout(timer)
      controller.abort()
      stop(video)
      video.removeAttribute('src')
      video.load()
      if (url) URL.revokeObjectURL(url)
    }
    function fail(message) {
      if (signal.aborted) return
      release()
      setError(message)
      setPhase('error')
    }
    async function record() {
      if (capturing || signal.aborted) return
      capturing = true
      clearTimeout(timer)
      setPhase('capture')
      try {
        const frames = await captureFrames(video, !file, signal, setPercent)
        if (signal.aborted) return
        stop(video)
        setPhase('compress')
        const media = await compressFrames(frames)
        if (!signal.aborted) done(media)
      } catch (cause) {fail(cause.message)}
    }
    async function play() {
      setPhase('opening')
      timer = setTimeout(() => fail(file ? 'O vídeo demorou para abrir. Tente outro arquivo ou grave aqui.' :
        'A câmera não iniciou. Verifique a permissão e tente novamente.'), 30000)
      try {
        // Start inline playback before waiting for decoded frames on mobile Safari.
        await video.play()
        if (signal.aborted) return
        clearTimeout(timer)
        if (!video.videoWidth) return fail('Não foi possível ler a imagem do vídeo.')
        if (file) record()
        else {
          action.current = record
          setPhase('ready')
        }
      } catch (cause) {
        if (signal.aborted) return
        clearTimeout(timer)
        if (cause.name === 'NotAllowedError') {
          action.current = play
          setPhase('manual')
        } else fail(file ? 'Este navegador não conseguiu reproduzir o vídeo. Tente outro arquivo.' : 'Não foi possível iniciar a câmera.')
      }
    }
    async function open() {
      setPhase('opening')
      setError('')
      setPercent(0)
      video.muted = true
      video.defaultMuted = true
      if (url) {
        video.src = url
        video.load()
      } else {
        if (!navigator.mediaDevices?.getUserMedia) return fail('Abra o link em HTTPS no Safari ou Chrome para usar a câmera.')
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: {facingMode: {ideal: side}, width: {ideal: 720}, height: {ideal: 720}}, audio: false,
          })
          if (signal.aborted) {stream.getTracks().forEach(track => track.stop()); return}
          video.srcObject = stream
          stream.getVideoTracks()[0].onended = () => fail('A câmera foi desconectada.')
        } catch (cause) {
          return fail(cause.name === 'NotAllowedError' ? 'Permita o acesso à câmera nas configurações do navegador.' :
            'Câmera indisponível. Feche outros aplicativos que usam a câmera.')
        }
      }
      play()
    }
    function interrupt() {
      if (document.hidden) fail('Captura interrompida. Mantenha esta tela aberta e tente novamente.')
    }
    document.addEventListener('visibilitychange', interrupt, {signal})
    window.addEventListener('pagehide', release, {signal})
    open()
    return release
  }, [file, side, attempt, done])

  return <Modal title="Criar boomerang" close={close} className="boom-camera">
    <video muted playsInline ref={player} aria-label="Prévia do boomerang" hidden={!!error} />
    <div role="status">
      {phase === 'opening' && (file ? 'Abrindo o vídeo…' : 'Aguardando a câmera…')}
      {phase === 'ready' && 'A gravação termina em 3 segundos, sem áudio.'}
      {phase === 'capture' && (file ? 'Preparando o vídeo…' : 'Gravando… ' + Math.ceil((100 - percent) * .03) + ' s')}
      {phase === 'compress' && 'Finalizando o boomerang…'}
    </div>
    {phase === 'capture' && <progress value={percent} max="100" aria-label="Progresso da captura" />}
    {error && <Notice error>{error}</Notice>}
    {phase === 'ready' && <div className="dialog-actions">
      <button className="button primary" onClick={() => action.current()}><Circle size={16} fill="currentColor" />Gravar 3 s</button>
      <button className="button secondary" aria-label="Alternar câmera" onClick={() => setSide(side === 'user' ? 'environment' : 'user')}><SwitchCamera /></button>
    </div>}
    {phase === 'manual' && <button className="button primary" onClick={() => action.current()}>{file ? 'Reproduzir vídeo' : 'Ativar câmera'}</button>}
    {error && <div className="dialog-actions">
      <button className="button primary" onClick={() => retry(n => n + 1)}>Tentar novamente</button>
      <button className="button secondary" onClick={gallery}>Escolher vídeo</button>
    </div>}
  </Modal>
}
