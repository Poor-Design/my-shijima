'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = ['cursor', 'bounds', 'sound', 'nap', 'nap-cancel', 'goodbye'];

contextBridge.exposeInMainWorld('oddling', {
  init: () => ipcRenderer.invoke('od:init'),
  frame: (f) => ipcRenderer.send('od:frame', f),
  save: (s) => ipcRenderer.send('od:save', s),
  menu: () => ipcRenderer.send('od:menu'),
  quitReady: () => ipcRenderer.send('od:quit-ready'),
  on: (channel, cb) => {
    if (!EVENTS.includes(channel)) return;
    ipcRenderer.on('od:' + channel, (_e, payload) => cb(payload));
  },
});
