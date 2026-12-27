import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { GsApi, OverlayEvent } from '../shared/types'

const api: GsApi = {
  bootstrap: () => ipcRenderer.invoke('bootstrap'),
  save: (state) => ipcRenderer.invoke('save', state),
  flushed: () => ipcRenderer.send('flushed'),
  applySettings: (settings) => ipcRenderer.invoke('applySettings', settings),
  suspendHotkeys: (suspended) => ipcRenderer.send('suspendHotkeys', suspended),
  setMode: (mode) => ipcRenderer.send('setMode', mode),
  modeRendered: (token, hasPins) => ipcRenderer.send('modeRendered', token, hasPins),
  setClickThrough: (through) => ipcRenderer.send('setClickThrough', through),
  capture: () => ipcRenderer.send('capture'),
  cropShot: (id, rect) => ipcRenderer.invoke('cropShot', id, rect),
  discardShot: () => ipcRenderer.send('discardShot'),
  saveImage: (data) => ipcRenderer.invoke('saveImage', data),
  openDataFolder: () => ipcRenderer.send('openDataFolder'),
  quit: () => ipcRenderer.send('quit'),
  onEvent: (listener) => {
    const handler = (_e: IpcRendererEvent, event: OverlayEvent): void => listener(event)
    ipcRenderer.on('event', handler)
    return () => ipcRenderer.off('event', handler)
  }
}

contextBridge.exposeInMainWorld('gs', api)
