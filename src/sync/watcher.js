const chokidar = require('chokidar');
const fs = require('fs');
const path = require('path');

const DEBOUNCE_MS = 1500;

const activeWatchers = new Map(); // pairId -> chokidar.FSWatcher
const debounceTimers = new Map(); // "pairId:filePath" -> Timeout

function startWatching(pair, onFileReady) {
  stopWatching(pair.id);

  const watcher = chokidar.watch(pair.localPath, {
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 1000, pollInterval: 200 },
  });

  const schedule = (filePath) => {
    const key = `${pair.id}:${filePath}`;
    if (debounceTimers.has(key)) clearTimeout(debounceTimers.get(key));
    debounceTimers.set(
      key,
      setTimeout(() => {
        debounceTimers.delete(key);
        onFileReady(pair, filePath);
      }, DEBOUNCE_MS),
    );
  };

  watcher.on('add', schedule);
  watcher.on('change', schedule);
  activeWatchers.set(pair.id, watcher);
}

function stopWatching(id) {
  const watcher = activeWatchers.get(id);
  if (watcher) {
    watcher.close();
    activeWatchers.delete(id);
  }
}

function stopAll() {
  for (const id of Array.from(activeWatchers.keys())) stopWatching(id);
}

function walkFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(full));
    else files.push(full);
  }
  return files;
}

async function walkAndSync(pair, onFileReady) {
  for (const file of walkFiles(pair.localPath)) {
    // eslint-disable-next-line no-await-in-loop
    await onFileReady(pair, file);
  }
}

module.exports = { startWatching, stopWatching, stopAll, walkAndSync };
