const { randomUUID } = require('crypto');
const path = require('path');
const { getSyncPairs, setSyncPairs, pushActivityLog } = require('../store');
const watcher = require('./watcher');
const onedrive = require('../services/onedrive');
const mediafire = require('../services/mediafire');

const SERVICES = { onedrive, mediafire };
const RETRY_DELAY_MS = 3000;

function getServiceModule(service) {
  const mod = SERVICES[service];
  if (!mod) throw new Error(`Servicio desconocido: ${service}`);
  return mod;
}

function listPairs() {
  return getSyncPairs();
}

function addPair({ localPath, service, remotePath }) {
  const pairs = getSyncPairs();
  const pair = {
    id: randomUUID(),
    localPath,
    service,
    remotePath: remotePath || '',
    active: true,
    createdAt: new Date().toISOString(),
  };
  pairs.push(pair);
  setSyncPairs(pairs);
  watcher.startWatching(pair, handleFileEvent);
  return pair;
}

function removePair(id) {
  const pairs = getSyncPairs().filter((p) => p.id !== id);
  setSyncPairs(pairs);
  watcher.stopWatching(id);
}

function setPairActive(id, active) {
  const pairs = getSyncPairs();
  const pair = pairs.find((p) => p.id === id);
  if (!pair) return null;
  pair.active = active;
  setSyncPairs(pairs);
  if (active) {
    watcher.startWatching(pair, handleFileEvent);
  } else {
    watcher.stopWatching(id);
  }
  return pair;
}

function remoteFolderFor(pair, localFilePath) {
  const relativeDir = path.relative(pair.localPath, path.dirname(localFilePath));
  const relativeParts = relativeDir && relativeDir !== '.' ? relativeDir.split(path.sep) : [];
  return [pair.remotePath, ...relativeParts].filter(Boolean).join('/');
}

async function uploadOnce(pair, localFilePath) {
  const mod = getServiceModule(pair.service);
  const remoteFolder = remoteFolderFor(pair, localFilePath);
  await mod.uploadFile(localFilePath, remoteFolder);
  return remoteFolder;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function handleFileEvent(pair, localFilePath) {
  try {
    const remoteFolder = await uploadOnce(pair, localFilePath);
    pushActivityLog({
      type: 'upload',
      service: pair.service,
      status: 'ok',
      message: `Subido: ${path.basename(localFilePath)} → ${pair.service}:${remoteFolder || '/'}`,
    });
  } catch (firstErr) {
    await wait(RETRY_DELAY_MS);
    try {
      const remoteFolder = await uploadOnce(pair, localFilePath);
      pushActivityLog({
        type: 'upload',
        service: pair.service,
        status: 'ok',
        message: `Subido (tras reintento): ${path.basename(localFilePath)} → ${pair.service}:${remoteFolder || '/'}`,
      });
    } catch (secondErr) {
      pushActivityLog({
        type: 'upload',
        service: pair.service,
        status: 'error',
        message: `Error subiendo "${localFilePath}": ${secondErr.message}`,
      });
    }
  }
}

function startAll() {
  for (const pair of getSyncPairs()) {
    if (pair.active) watcher.startWatching(pair, handleFileEvent);
  }
}

function stopAll() {
  watcher.stopAll();
}

async function syncNow(id) {
  const pair = getSyncPairs().find((p) => p.id === id);
  if (!pair) throw new Error('Par de sincronización no encontrado.');
  await watcher.walkAndSync(pair, handleFileEvent);
}

async function listRemoteFolder(service, remotePath) {
  return getServiceModule(service).listFolder(remotePath);
}

async function downloadRemoteFolder(service, remotePath, localDestPath, onProgress) {
  const mod = getServiceModule(service);
  await mod.downloadFolder(remotePath, localDestPath, (fileName) => {
    pushActivityLog({
      type: 'download',
      service,
      status: 'ok',
      message: `Descargado: ${fileName}`,
    });
    if (onProgress) onProgress(fileName);
  });
}

module.exports = {
  listPairs,
  addPair,
  removePair,
  setPairActive,
  startAll,
  stopAll,
  syncNow,
  listRemoteFolder,
  downloadRemoteFolder,
};
