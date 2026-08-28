const { safeStorage } = require('electron');
const Store = require('electron-store');

const store = new Store({ name: 'cloud-sync-config' });

function encrypt(value) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('El cifrado del sistema operativo no está disponible en esta máquina.');
  }
  return safeStorage.encryptString(JSON.stringify(value)).toString('base64');
}

function decrypt(base64) {
  if (base64 == null) return null;
  const buffer = Buffer.from(base64, 'base64');
  return JSON.parse(safeStorage.decryptString(buffer));
}

function saveSecret(key, value) {
  store.set(`secrets.${key}`, encrypt(value));
}

function loadSecret(key) {
  const raw = store.get(`secrets.${key}`);
  return raw ? decrypt(raw) : null;
}

function clearSecret(key) {
  store.delete(`secrets.${key}`);
}

function getSyncPairs() {
  return store.get('syncPairs', []);
}

function setSyncPairs(pairs) {
  store.set('syncPairs', pairs);
}

function getActivityLog() {
  return store.get('activityLog', []);
}

function pushActivityLog(entry) {
  const log = getActivityLog();
  log.unshift({ ...entry, timestamp: new Date().toISOString() });
  store.set('activityLog', log.slice(0, 200));
  return log[0];
}

module.exports = {
  store,
  saveSecret,
  loadSecret,
  clearSecret,
  getSyncPairs,
  setSyncPairs,
  getActivityLog,
  pushActivityLog,
};
