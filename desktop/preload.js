// BOKK TV Desktop — Preload Bridge
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('BOKK_DESKTOP', {
  isDesktop: true,
  platform: process.platform,
  navigateMode: (mode) => ipcRenderer.invoke('desktop:navigate', mode),
  toggleFullscreen: () => ipcRenderer.invoke('desktop:toggle-fullscreen'),
});

