'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const SEND = ['pet:hover', 'pet:click', 'pet:dismiss-all', 'pet:drag-start', 'pet:drag-end', 'pet:menu', 'pet:ready'];
const ON = ['pet:update', 'pet:ring', 'pet:react'];

contextBridge.exposeInMainWorld('pet', {
  send: (channel, data) => {
    if (SEND.includes(channel)) ipcRenderer.send(channel, data);
  },
  on: (channel, cb) => {
    if (ON.includes(channel)) ipcRenderer.on(channel, (_e, data) => cb(data));
  },
});
