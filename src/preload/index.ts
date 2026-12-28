import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { GsApi, OverlayEvent } from '../shared/types'

/** The main process reads only PNG and JPEG, so WebP and others are converted here. */
async function toPng(data: ArrayBuffer): Promise<ArrayBuffer> {
  const start = new Uint8Array(data, 0, Math.min(4, data.byteLength))
  if ((start[0] === 0x89 && start[1] === 0x50) || (start[0] === 0xff && start[1] === 0xd8)) return data
  const image = await createImageBitmap(new Blob([data]))
  const canvas = new OffscreenCanvas(image.width, image.height)
  canvas.getContext('2d')!.drawImage(image, 0, 0)
  return (await canvas.convertToBlob()).arrayBuffer()
}

const api: GsApi = {
  bootstrap: () => ipcRenderer.invoke('bootstrap'),
  save: (state) => ipcRenderer.invoke('save', state),
  flushed: () => ipcRenderer.send('flushed'),
  applySettings: (settings) => ipcRenderer.invoke('applySettings', settings),
  suspendHotkeys: (suspended) => ipcRenderer.send('suspendHotkeys', suspended),
  setMode: (mode) => ipcRenderer.send('setMode', mode),
  setPinsVisible: (visible) => ipcRenderer.invoke('setPinsVisible', visible),
  showBriefly: (ms) => ipcRenderer.send('showBriefly', ms),
  modeRendered: (token, hasPins) => ipcRenderer.send('modeRendered', token, hasPins),
  setClickThrough: (through) => ipcRenderer.send('setClickThrough', through),
  capture: () => ipcRenderer.send('capture'),
  cropShot: (id, rect) => ipcRenderer.invoke('cropShot', id, rect),
  discardShot: () => ipcRenderer.send('discardShot'),
  saveImage: async (data) => ipcRenderer.invoke('saveImage', await toPng(data).catch(() => data)),
  readImage: (file) => ipcRenderer.invoke('readImage', file),
  restPages: (rest) => ipcRenderer.send('restPages', rest),
  endStuckPages: () => ipcRenderer.invoke('endStuckPages'),
  openExternal: (url) => ipcRenderer.send('openExternal', url),
  clearWebData: () => ipcRenderer.invoke('clearWebData'),
  exportData: () => ipcRenderer.invoke('exportData'),
  importData: () => ipcRenderer.invoke('importData'),
  listBackups: () => ipcRenderer.invoke('listBackups'),
  restoreBackup: (name) => ipcRenderer.invoke('restoreBackup', name),
  openDataFolder: () => ipcRenderer.send('openDataFolder'),
  quit: () => ipcRenderer.send('quit'),
  restart: () => ipcRenderer.send('restart'),
  onEvent: (listener) => {
    const handler = (_e: IpcRendererEvent, event: OverlayEvent): void => listener(event)
    ipcRenderer.on('event', handler)
    return () => ipcRenderer.off('event', handler)
  }
}

contextBridge.exposeInMainWorld('gs', api)
