import { type PluginListenerHandle, registerPlugin } from '@capacitor/core'

/** See PhonePlugin.java */
export interface PhonePlugin {
  /** Android 17 and later ask before an app may reach other devices on the network. */
  askNetwork(): Promise<{ granted: boolean }>
  name(): Promise<{ name: string }>
  shared(): Promise<{ text: string }>
  addListener(event: 'shared', fn: () => void): Promise<PluginListenerHandle>
}

export const Phone = registerPlugin<PhonePlugin>('Phone')
