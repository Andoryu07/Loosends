import jsQR from 'jsqr'

/** Watch the camera until a QR code turns up. Returns a function that stops looking. */
export function scan(video: HTMLVideoElement, found: (text: string) => void, failed: () => void): () => void {
  let stopped = false
  let stream: MediaStream | null = null
  let timer = 0
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const stop = () => {
    stopped = true
    clearTimeout(timer)
    for (const t of stream?.getTracks() ?? []) t.stop()
  }
  const look = () => {
    if (stopped || !ctx) return
    if (video.videoWidth) {
      const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight))
      canvas.width = video.videoWidth * scale
      canvas.height = video.videoHeight * scale
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const code = jsQR(data, width, height, { inversionAttempts: 'dontInvert' })
      if (code?.data) {
        stop()
        found(code.data)
        return
      }
    }
    timer = window.setTimeout(look, 120)
  }
  navigator.mediaDevices
    ?.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } })
    .then((s) => {
      stream = s
      if (stopped) return stop()
      video.srcObject = s
      void video.play()
      look()
    })
    .catch(() => !stopped && failed()) ?? failed()
  return stop
}
