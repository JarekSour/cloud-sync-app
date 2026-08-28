const fs = require('fs');
const path = require('path');
const msal = require('@azure/msal-node');
const { Client } = require('@microsoft/microsoft-graph-client');
const fetch = require('node-fetch');
const { saveSecret, loadSecret, clearSecret } = require('../store');

const SCOPES = ['Files.ReadWrite', 'offline_access', 'User.Read'];
const LARGE_FILE_THRESHOLD = 4 * 1024 * 1024; // 4MB
const UPLOAD_CHUNK_SIZE = 5 * 1024 * 1024; // multiple of 320 KiB, required by Graph

let pcaInstance = null;
let pcaClientId = null;

function encodePath(remotePath) {
  return remotePath
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
}

function buildCachePlugin() {
  return {
    beforeCacheAccess: async (cacheContext) => {
      const cached = loadSecret('onedrive_msal_cache');
      if (cached) cacheContext.tokenCache.deserialize(cached);
    },
    afterCacheAccess: async (cacheContext) => {
      if (cacheContext.cacheHasChanged) {
        saveSecret('onedrive_msal_cache', cacheContext.tokenCache.serialize());
      }
    },
  };
}

function getPca(clientId) {
  if (pcaInstance && pcaClientId === clientId) return pcaInstance;
  pcaClientId = clientId;
  pcaInstance = new msal.PublicClientApplication({
    auth: {
      clientId,
      authority: 'https://login.microsoftonline.com/common',
    },
    cache: { cachePlugin: buildCachePlugin() },
  });
  return pcaInstance;
}

function isConnected() {
  return Boolean(loadSecret('onedrive_client_id') && loadSecret('onedrive_account'));
}

function getStatus() {
  const account = loadSecret('onedrive_account');
  return {
    connected: isConnected(),
    username: account ? account.username : null,
  };
}

async function connect(clientId, onCode) {
  const app = getPca(clientId);
  const result = await app.acquireTokenByDeviceCode({
    scopes: SCOPES,
    deviceCodeCallback: (response) => {
      onCode({
        message: response.message,
        userCode: response.userCode,
        verificationUri: response.verificationUri,
      });
    },
  });
  saveSecret('onedrive_client_id', clientId);
  saveSecret('onedrive_account', result.account);
  return { username: result.account.username };
}

function disconnect() {
  clearSecret('onedrive_client_id');
  clearSecret('onedrive_account');
  clearSecret('onedrive_msal_cache');
  pcaInstance = null;
  pcaClientId = null;
}

async function getAccessToken() {
  const clientId = loadSecret('onedrive_client_id');
  const account = loadSecret('onedrive_account');
  if (!clientId || !account) {
    throw new Error('OneDrive no está conectado.');
  }
  const app = getPca(clientId);
  const result = await app.acquireTokenSilent({ account, scopes: SCOPES });
  return result.accessToken;
}

function getClient() {
  return Client.init({
    authProvider: async (done) => {
      try {
        const token = await getAccessToken();
        done(null, token);
      } catch (err) {
        done(err, null);
      }
    },
  });
}

async function ensureFolder(client, remotePath) {
  if (!remotePath) return;
  const segments = remotePath.split('/').filter(Boolean);
  let currentPath = '';
  for (const segment of segments) {
    const parentPath = currentPath;
    currentPath = currentPath ? `${currentPath}/${segment}` : segment;
    try {
      await client.api(`/me/drive/root:/${encodePath(currentPath)}`).get();
    } catch (err) {
      if (err.statusCode === 404) {
        const parentEndpoint = parentPath
          ? `/me/drive/root:/${encodePath(parentPath)}:/children`
          : '/me/drive/root/children';
        await client.api(parentEndpoint).post({
          name: segment,
          folder: {},
          '@microsoft.graph.conflictBehavior': 'replace',
        });
      } else {
        throw err;
      }
    }
  }
}

async function uploadLarge(client, localPath, remoteFilePath, size) {
  const session = await client
    .api(`/me/drive/root:/${encodePath(remoteFilePath)}:/createUploadSession`)
    .post({ item: { '@microsoft.graph.conflictBehavior': 'replace' } });
  const uploadUrl = session.uploadUrl;
  const fd = fs.openSync(localPath, 'r');
  try {
    let offset = 0;
    while (offset < size) {
      const end = Math.min(offset + UPLOAD_CHUNK_SIZE, size) - 1;
      const length = end - offset + 1;
      const buffer = Buffer.alloc(length);
      fs.readSync(fd, buffer, 0, length, offset);
      const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Length': String(length),
          'Content-Range': `bytes ${offset}-${end}/${size}`,
        },
        body: buffer,
      });
      if (!res.ok && res.status !== 202) {
        throw new Error(`Fallo al subir ${remoteFilePath}: ${res.status} ${await res.text()}`);
      }
      offset = end + 1;
    }
  } finally {
    fs.closeSync(fd);
  }
}

async function uploadFile(localPath, remoteFolderPath) {
  const client = getClient();
  await ensureFolder(client, remoteFolderPath);
  const fileName = path.basename(localPath);
  const remoteFilePath = remoteFolderPath ? `${remoteFolderPath}/${fileName}` : fileName;
  const stats = fs.statSync(localPath);

  if (stats.size <= LARGE_FILE_THRESHOLD) {
    const content = fs.readFileSync(localPath);
    await client.api(`/me/drive/root:/${encodePath(remoteFilePath)}:/content`).put(content);
  } else {
    await uploadLarge(client, localPath, remoteFilePath, stats.size);
  }
}

async function listFolder(remotePath) {
  const client = getClient();
  const endpoint = remotePath
    ? `/me/drive/root:/${encodePath(remotePath)}:/children`
    : '/me/drive/root/children';
  const res = await client.api(endpoint).get();
  return res.value.map((item) => ({
    name: item.name,
    isFolder: Boolean(item.folder),
    size: item.size,
  }));
}

async function downloadFile(client, remoteFilePath, localFilePath) {
  const meta = await client.api(`/me/drive/root:/${encodePath(remoteFilePath)}`).get();
  const downloadUrl = meta['@microsoft.graph.downloadUrl'];
  const res = await fetch(downloadUrl);
  if (!res.ok) {
    throw new Error(`Error al descargar ${remoteFilePath}: ${res.status}`);
  }
  await new Promise((resolve, reject) => {
    const dest = fs.createWriteStream(localFilePath);
    res.body.pipe(dest);
    res.body.on('error', reject);
    dest.on('finish', resolve);
    dest.on('error', reject);
  });
}

async function downloadFolder(remotePath, localDestPath, onFile) {
  fs.mkdirSync(localDestPath, { recursive: true });
  const client = getClient();
  const items = await listFolder(remotePath);
  for (const item of items) {
    const itemRemotePath = remotePath ? `${remotePath}/${item.name}` : item.name;
    const itemLocalPath = path.join(localDestPath, item.name);
    if (item.isFolder) {
      await downloadFolder(itemRemotePath, itemLocalPath, onFile);
    } else {
      await downloadFile(client, itemRemotePath, itemLocalPath);
      if (onFile) onFile(itemRemotePath);
    }
  }
}

module.exports = {
  isConnected,
  getStatus,
  connect,
  disconnect,
  uploadFile,
  listFolder,
  downloadFolder,
};
