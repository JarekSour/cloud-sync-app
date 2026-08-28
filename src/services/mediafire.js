// Integración con la API pública de MediaFire (developers.mediafire.com).
// A diferencia de Microsoft Graph, esta API es menos estandarizada: si algún
// endpoint devuelve un formato distinto al esperado, revisar la doc oficial
// y ajustar los nombres de campo usados abajo (están todos centralizados
// en mfCall/listFoldersRaw/listFilesRaw).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const fetch = require('node-fetch');
const FormData = require('form-data');
const { saveSecret, loadSecret, clearSecret } = require('../store');

const API_BASE = 'https://www.mediafire.com/api/1.5/';

function isConnected() {
  return Boolean(loadSecret('mediafire_session_token') && loadSecret('mediafire_email'));
}

function getStatus() {
  return {
    connected: isConnected(),
    email: loadSecret('mediafire_email'),
  };
}

function disconnect() {
  clearSecret('mediafire_session_token');
  clearSecret('mediafire_app_id');
  clearSecret('mediafire_api_key');
  clearSecret('mediafire_email');
}

async function connect(appId, apiKey, email, password) {
  const signature = crypto
    .createHash('sha1')
    .update(`${email}${password}${appId}${apiKey}`)
    .digest('hex');
  const query = new URLSearchParams({
    email,
    password,
    application_id: appId,
    signature,
    response_format: 'json',
  });
  const res = await fetch(`${API_BASE}user/get_session_token.php?${query.toString()}`);
  const data = await res.json();
  if (!data.response || data.response.result !== 'Success') {
    const reason = data.response ? data.response.message : 'error desconocido';
    throw new Error(`No se pudo conectar a MediaFire: ${reason}`);
  }
  saveSecret('mediafire_session_token', data.response.session_token);
  saveSecret('mediafire_app_id', appId);
  saveSecret('mediafire_api_key', apiKey);
  saveSecret('mediafire_email', email);
  return { email };
}

async function getFreshSessionToken() {
  const token = loadSecret('mediafire_session_token');
  if (!token) throw new Error('MediaFire no está conectado.');
  const query = new URLSearchParams({ session_token: token, response_format: 'json' });
  const res = await fetch(`${API_BASE}user/renew_token.php?${query.toString()}`);
  const data = await res.json();
  if (!data.response || data.response.result !== 'Success' || !data.response.session_token) {
    throw new Error('No se pudo renovar la sesión de MediaFire. Reconectá la cuenta en la pestaña Cuentas.');
  }
  saveSecret('mediafire_session_token', data.response.session_token);
  return data.response.session_token;
}

async function mfCall(endpoint, params = {}) {
  const token = await getFreshSessionToken();
  const query = new URLSearchParams({
    ...params,
    session_token: token,
    response_format: 'json',
  });
  const res = await fetch(`${API_BASE}${endpoint}?${query.toString()}`);
  const data = await res.json();
  if (!data.response) {
    throw new Error('Respuesta inválida de la API de MediaFire.');
  }
  if (data.response.result && data.response.result !== 'Success') {
    throw new Error(`MediaFire: ${data.response.message || data.response.result}`);
  }
  return data.response;
}

async function listFoldersRaw(folderKey) {
  const res = await mfCall('folder/get_content.php', {
    folder_key: folderKey || '',
    content_type: 'folders',
  });
  return (res.folder_content && res.folder_content.folders) || [];
}

async function listFilesRaw(folderKey) {
  const res = await mfCall('folder/get_content.php', {
    folder_key: folderKey || '',
    content_type: 'files',
  });
  return (res.folder_content && res.folder_content.files) || [];
}

async function resolveFolderKey(remotePath, { create } = { create: false }) {
  if (!remotePath) return '';
  const segments = remotePath.split('/').filter(Boolean);
  let parentKey = '';
  for (const segment of segments) {
    const folders = await listFoldersRaw(parentKey);
    const match = folders.find((f) => f.name === segment);
    if (match) {
      parentKey = match.folderkey;
      continue;
    }
    if (!create) {
      throw new Error(`No se encontró la carpeta remota "${segment}" en MediaFire.`);
    }
    const created = await mfCall('folder/create.php', {
      folder_name: segment,
      parent_key: parentKey,
      action_on_duplicate: 'skip',
    });
    parentKey = created.folder_key;
  }
  return parentKey;
}

async function listFolder(remotePath) {
  const folderKey = await resolveFolderKey(remotePath, { create: false });
  const [folders, files] = await Promise.all([listFoldersRaw(folderKey), listFilesRaw(folderKey)]);
  return [
    ...folders.map((f) => ({ name: f.name, isFolder: true, size: null })),
    ...files.map((f) => ({ name: f.filename, isFolder: false, size: Number(f.size) || null })),
  ];
}

async function uploadFile(localPath, remoteFolderPath) {
  const folderKey = await resolveFolderKey(remoteFolderPath, { create: true });
  const token = await getFreshSessionToken();
  const form = new FormData();
  form.append('filedrop', fs.createReadStream(localPath), path.basename(localPath));
  const query = new URLSearchParams({
    session_token: token,
    folder_key: folderKey,
    response_format: 'json',
    action_on_duplicate: 'replace',
  });
  const res = await fetch(`${API_BASE}upload/simple.php?${query.toString()}`, {
    method: 'POST',
    body: form,
    headers: form.getHeaders(),
  });
  const data = await res.json();
  if (!data.response || data.response.result !== 'Success') {
    throw new Error(`Error al subir "${path.basename(localPath)}" a MediaFire: ${JSON.stringify(data.response)}`);
  }
  return data.response;
}

async function downloadFolder(remotePath, localDestPath, onFile) {
  fs.mkdirSync(localDestPath, { recursive: true });
  const folderKey = await resolveFolderKey(remotePath, { create: false });
  const [folders, files] = await Promise.all([listFoldersRaw(folderKey), listFilesRaw(folderKey)]);

  for (const folder of folders) {
    const childRemotePath = remotePath ? `${remotePath}/${folder.name}` : folder.name;
    await downloadFolder(childRemotePath, path.join(localDestPath, folder.name), onFile);
  }

  for (const file of files) {
    const links = await mfCall('file/get_links.php', {
      quick_key: file.quickkey,
      link_type: 'direct_download',
    });
    const directUrl = links.links && links.links[0] && links.links[0].direct_download;
    if (!directUrl) {
      throw new Error(`No se pudo obtener el link de descarga para "${file.filename}".`);
    }
    const res = await fetch(directUrl);
    if (!res.ok) {
      throw new Error(`Error al descargar "${file.filename}": ${res.status}`);
    }
    await new Promise((resolve, reject) => {
      const dest = fs.createWriteStream(path.join(localDestPath, file.filename));
      res.body.pipe(dest);
      res.body.on('error', reject);
      dest.on('finish', resolve);
      dest.on('error', reject);
    });
    if (onFile) onFile(file.filename);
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
