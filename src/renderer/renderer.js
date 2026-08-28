// --- Tabs ---

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
  });
});

// --- Utilidades ---

function setStatus(el, text, connected) {
  el.textContent = text;
  el.classList.toggle('connected', Boolean(connected));
}

async function refreshActivityLog() {
  const log = await window.api.activity.getLog();
  const list = document.getElementById('activity-log');
  list.innerHTML = '';
  for (const entry of log.slice(0, 50)) {
    const li = document.createElement('li');
    li.className = entry.status || '';
    const time = new Date(entry.timestamp).toLocaleTimeString();
    li.textContent = `[${time}] ${entry.message}`;
    list.appendChild(li);
  }
}

// --- OneDrive ---

async function refreshOneDriveStatus() {
  const status = await window.api.onedrive.status();
  const el = document.getElementById('onedrive-status');
  setStatus(el, status.connected ? `Conectado como ${status.username}` : 'No conectado', status.connected);
}

document.getElementById('onedrive-connect-btn').addEventListener('click', async () => {
  const clientId = document.getElementById('onedrive-client-id').value.trim();
  if (!clientId) {
    alert('Ingresá el Client ID de tu Azure App Registration (ver SETUP.md).');
    return;
  }
  const codeBox = document.getElementById('onedrive-device-code');
  codeBox.classList.remove('hidden');
  codeBox.textContent = 'Iniciando conexión...';
  try {
    await window.api.onedrive.connect(clientId);
    codeBox.classList.add('hidden');
    await refreshOneDriveStatus();
  } catch (err) {
    codeBox.textContent = `Error: ${err.message}`;
  }
});

document.getElementById('onedrive-disconnect-btn').addEventListener('click', async () => {
  await window.api.onedrive.disconnect();
  await refreshOneDriveStatus();
});

window.api.onedrive.onDeviceCode((info) => {
  const codeBox = document.getElementById('onedrive-device-code');
  codeBox.classList.remove('hidden');
  codeBox.textContent = info.message;
});

// --- MediaFire ---

async function refreshMediaFireStatus() {
  const status = await window.api.mediafire.status();
  const el = document.getElementById('mediafire-status');
  setStatus(el, status.connected ? `Conectado como ${status.email}` : 'No conectado', status.connected);
}

document.getElementById('mediafire-connect-btn').addEventListener('click', async () => {
  const appId = document.getElementById('mediafire-app-id').value.trim();
  const apiKey = document.getElementById('mediafire-api-key').value.trim();
  const email = document.getElementById('mediafire-email').value.trim();
  const password = document.getElementById('mediafire-password').value;
  if (!appId || !apiKey || !email || !password) {
    alert('Completá Application ID, API Key, email y contraseña (ver SETUP.md).');
    return;
  }
  try {
    await window.api.mediafire.connect({ appId, apiKey, email, password });
    document.getElementById('mediafire-password').value = '';
    await refreshMediaFireStatus();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById('mediafire-disconnect-btn').addEventListener('click', async () => {
  await window.api.mediafire.disconnect();
  await refreshMediaFireStatus();
});

// --- Sincronizar ---

let chosenSyncLocalPath = null;

document.getElementById('sync-pick-folder-btn').addEventListener('click', async () => {
  const folder = await window.api.selectFolder();
  if (folder) {
    chosenSyncLocalPath = folder;
    document.getElementById('sync-local-path').value = folder;
  }
});

async function refreshSyncPairs() {
  const pairs = await window.api.sync.listPairs();
  const body = document.getElementById('sync-pairs-body');
  body.innerHTML = '';
  for (const pair of pairs) {
    const tr = document.createElement('tr');

    const tdLocal = document.createElement('td');
    tdLocal.textContent = pair.localPath;

    const tdService = document.createElement('td');
    tdService.textContent = pair.service;

    const tdRemote = document.createElement('td');
    tdRemote.textContent = pair.remotePath || '/';

    const tdStatus = document.createElement('td');
    tdStatus.textContent = pair.active ? 'Activo' : 'Pausado';

    const tdActions = document.createElement('td');

    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'link';
    toggleBtn.textContent = pair.active ? 'Pausar' : 'Reanudar';
    toggleBtn.addEventListener('click', async () => {
      await window.api.sync.setActive(pair.id, !pair.active);
      await refreshSyncPairs();
    });

    const syncBtn = document.createElement('button');
    syncBtn.className = 'link';
    syncBtn.textContent = 'Sync ahora';
    syncBtn.addEventListener('click', async () => {
      syncBtn.disabled = true;
      syncBtn.textContent = 'Sincronizando...';
      try {
        await window.api.sync.syncNow(pair.id);
      } finally {
        syncBtn.disabled = false;
        syncBtn.textContent = 'Sync ahora';
        await refreshActivityLog();
      }
    });

    const removeBtn = document.createElement('button');
    removeBtn.className = 'danger';
    removeBtn.textContent = 'Quitar';
    removeBtn.addEventListener('click', async () => {
      await window.api.sync.removePair(pair.id);
      await refreshSyncPairs();
    });

    tdActions.append(toggleBtn, syncBtn, removeBtn);
    tr.append(tdLocal, tdService, tdRemote, tdStatus, tdActions);
    body.appendChild(tr);
  }
}

document.getElementById('sync-add-btn').addEventListener('click', async () => {
  if (!chosenSyncLocalPath) {
    alert('Elegí primero una carpeta local.');
    return;
  }
  const service = document.getElementById('sync-service').value;
  const remotePath = document.getElementById('sync-remote-path').value.trim();
  await window.api.sync.addPair({ localPath: chosenSyncLocalPath, service, remotePath });
  chosenSyncLocalPath = null;
  document.getElementById('sync-local-path').value = '';
  document.getElementById('sync-remote-path').value = '';
  await refreshSyncPairs();
});

// --- Descargar ---

document.getElementById('download-list-btn').addEventListener('click', async () => {
  const service = document.getElementById('download-service').value;
  const remotePath = document.getElementById('download-remote-path').value.trim();
  const listEl = document.getElementById('download-remote-listing');
  listEl.innerHTML = '<li>Cargando...</li>';
  try {
    const items = await window.api.remote.listFolder(service, remotePath);
    listEl.innerHTML = '';
    if (items.length === 0) {
      listEl.innerHTML = '<li>(vacío)</li>';
    }
    for (const item of items) {
      const li = document.createElement('li');
      li.textContent = `${item.isFolder ? '📁' : '📄'} ${item.name}`;
      listEl.appendChild(li);
    }
  } catch (err) {
    listEl.innerHTML = `<li>Error: ${err.message}</li>`;
  }
});

let chosenDownloadLocalPath = null;

document.getElementById('download-pick-folder-btn').addEventListener('click', async () => {
  const folder = await window.api.selectFolder();
  if (folder) {
    chosenDownloadLocalPath = folder;
    document.getElementById('download-local-path').value = folder;
  }
});

document.getElementById('download-start-btn').addEventListener('click', async () => {
  if (!chosenDownloadLocalPath) {
    alert('Elegí primero una carpeta local destino.');
    return;
  }
  const service = document.getElementById('download-service').value;
  const remotePath = document.getElementById('download-remote-path').value.trim();
  const progressEl = document.getElementById('download-progress');
  progressEl.textContent = 'Descargando...';
  try {
    await window.api.remote.downloadFolder(service, remotePath, chosenDownloadLocalPath);
    progressEl.textContent = 'Descarga completa.';
  } catch (err) {
    progressEl.textContent = `Error: ${err.message}`;
  } finally {
    await refreshActivityLog();
  }
});

window.api.remote.onDownloadProgress((info) => {
  document.getElementById('download-progress').textContent = `Descargando: ${info.fileName}`;
});

// --- Init ---

(async function init() {
  await refreshOneDriveStatus();
  await refreshMediaFireStatus();
  await refreshSyncPairs();
  await refreshActivityLog();
  setInterval(refreshActivityLog, 5000);
})();
