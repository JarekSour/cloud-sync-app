const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  selectFolder: () => ipcRenderer.invoke('select-folder'),

  onedrive: {
    status: () => ipcRenderer.invoke('onedrive:status'),
    connect: (clientId) => ipcRenderer.invoke('onedrive:connect', clientId),
    disconnect: () => ipcRenderer.invoke('onedrive:disconnect'),
    onDeviceCode: (callback) => {
      ipcRenderer.on('onedrive:device-code', (event, info) => callback(info));
    },
  },

  mediafire: {
    status: () => ipcRenderer.invoke('mediafire:status'),
    connect: (creds) => ipcRenderer.invoke('mediafire:connect', creds),
    disconnect: () => ipcRenderer.invoke('mediafire:disconnect'),
  },

  sync: {
    listPairs: () => ipcRenderer.invoke('sync:list-pairs'),
    addPair: (pair) => ipcRenderer.invoke('sync:add-pair', pair),
    removePair: (id) => ipcRenderer.invoke('sync:remove-pair', id),
    setActive: (id, active) => ipcRenderer.invoke('sync:set-active', { id, active }),
    syncNow: (id) => ipcRenderer.invoke('sync:now', id),
  },

  remote: {
    listFolder: (service, remotePath) => ipcRenderer.invoke('remote:list-folder', { service, remotePath }),
    downloadFolder: (service, remotePath, localDestPath) =>
      ipcRenderer.invoke('remote:download-folder', { service, remotePath, localDestPath }),
    onDownloadProgress: (callback) => {
      ipcRenderer.on('download:progress', (event, info) => callback(info));
    },
  },

  activity: {
    getLog: () => ipcRenderer.invoke('activity:get-log'),
  },
});
