import '@fontsource-variable/familjen-grotesk/index.css'
import { createRoot } from 'react-dom/client'
import { App } from './app'
import { type Host, HostContext } from './host'
import './style.css'

async function pickHost(): Promise<Host> {
  if ('loosends' in window) return (await import('./host-desktop')).desktopHost()
  const { Capacitor } = await import('@capacitor/core')
  if (Capacitor.isNativePlatform()) return (await import('../phone/host')).phoneHost()
  return (await import('./host-demo')).demoHost()
}

pickHost().then((host) => {
  document.documentElement.dataset.on = host.phone ? 'phone' : 'desktop'
  createRoot(document.getElementById('root')!).render(
    <HostContext value={host}>
      <App />
    </HostContext>,
  )
})
