const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');

const onedrive = require('./services/onedrive');
const mediafire = require('./services/mediafire');
const manager = require('./sync/manager');
const { getActivityLog } = require('./store');

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 980,
    height: 700,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  manager.startAll();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  manager.stopAll();
  if (process.platform !== 'darwin') app.quit();
});

// --- Selección de carpetas ---

ipcMain.handle('select-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

// --- OneDrive ---

ipcMain.handle('onedrive:status', () => onedrive.getStatus());

ipcMain.handle('onedrive:connect', async (event, clientId) => {
  const account = await onedrive.connect(clientId, (codeInfo) => {
    event.sender.send('onedrive:device-code', codeInfo);
  });
  return account;
});

ipcMain.handle('onedrive:disconnect', () => {
  onedrive.disconnect();
});

// --- MediaFire ---

ipcMain.handle('mediafire:status', () => mediafire.getStatus());

ipcMain.handle('mediafire:connect', async (event, { appId, apiKey, email, password }) => {
  return mediafire.connect(appId, apiKey, email, password);
});

ipcMain.handle('mediafire:disconnect', () => {
  mediafire.disconnect();
});

// --- Pares de sincronización ---

ipcMain.handle('sync:list-pairs', () => manager.listPairs());

ipcMain.handle('sync:add-pair', (event, pairInput) => manager.addPair(pairInput));

ipcMain.handle('sync:remove-pair', (event, id) => manager.removePair(id));

ipcMain.handle('sync:set-active', (event, { id, active }) => manager.setPairActive(id, active));

ipcMain.handle('sync:now', (event, id) => manager.syncNow(id));

// --- Navegación y descarga remota ---

ipcMain.handle('remote:list-folder', (event, { service, remotePath }) =>
  manager.listRemoteFolder(service, remotePath),
);

ipcMain.handle('remote:download-folder', async (event, { service, remotePath, localDestPath }) => {
  await manager.downloadRemoteFolder(service, remotePath, localDestPath, (fileName) => {
    event.sender.send('download:progress', { fileName });
  });
});

// --- Log de actividad ---

ipcMain.handle('activity:get-log', () => getActivityLog());
