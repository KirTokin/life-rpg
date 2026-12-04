// ===== Личная фотохронология: файлы только на этом устройстве =====
// IndexedDB, база life-rpg-photos. Каждое фото принадлежит профилю: id аккаунта при входе или 'local' без входа.
// Фото не попадают в журнал, синхронизацию, обычный JSON-экспорт и репозиторий. Успех записи сообщается
// только после завершения транзакции (oncomplete) — то есть когда браузер подтвердил сохранение.
const PHOTO_DB = 'life-rpg-photos';
const PHOTO_STORE = 'photos';
const PHOTO_MAX_BYTES = 25 * 1024 * 1024;

let photoDbPromise = null;
function photoDb() {
  if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB недоступен в этом браузере'));
  if (!photoDbPromise) {
    photoDbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(PHOTO_DB, 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore(PHOTO_STORE, { keyPath: 'id' });
        store.createIndex('profile', 'profile', { unique: false });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('Хранилище фото занято другой вкладкой'));
    });
    photoDbPromise.catch(() => { photoDbPromise = null; });
  }
  return photoDbPromise;
}

function photoTx(mode, fn) {
  return photoDb().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, mode);
    const store = tx.objectStore(PHOTO_STORE);
    let result;
    Promise.resolve(fn(store, r => { result = r; })).catch(reject);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Запись прервана'));
  }));
}

// Метаданные без файлов (для списка); файлы — отдельно, по запросу
function listPhotos(profile) {
  return photoTx('readonly', (store, done) => {
    const req = store.index('profile').getAll(IDBKeyRange.only(profile));
    req.onsuccess = () => done(req.result.map(({ blob, ...meta }) => ({ ...meta, blob })));
  }).then(list => list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt)));
}

function addPhoto(profile, file, date, caption) {
  if (!file || !/^image\//.test(file.type)) return Promise.reject(new Error('Выбери файл изображения'));
  if (file.size > PHOTO_MAX_BYTES) return Promise.reject(new Error(`Файл больше ${PHOTO_MAX_BYTES / 1024 / 1024} МБ`));
  const rec = { id: crypto.randomUUID(), profile, date, caption: (caption ?? '').slice(0, 200), name: file.name || 'photo',
    type: file.type, size: file.size, createdAt: Date.now(), blob: file };
  return photoTx('readwrite', (store) => { store.add(rec); }).then(() => rec);
}

function deletePhoto(id) {
  return photoTx('readwrite', (store) => { store.delete(id); });
}

function photoErrorText(e) {
  const name = e?.name ?? '';
  if (name === 'QuotaExceededError' || /quota/i.test(e?.message ?? '')) return 'На устройстве не хватает места для фото — оно не сохранено';
  if (name === 'InvalidStateError' || name === 'UnknownError') return 'Хранилище фото недоступно (например, в приватном режиме) — фото не сохранено';
  return e?.message || 'Не удалось сохранить фото';
}

// ----- Выгрузка оригиналов: ZIP без сжатия (фото уже сжаты), без сторонних библиотек -----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

async function zipPhotos(photos) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  const used = new Set();
  for (const p of photos) {
    const ext = (p.name.match(/\.[a-z0-9]{2,5}$/i)?.[0] ?? `.${(p.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')}`).toLowerCase();
    let base = `${p.date}${p.caption ? '-' + p.caption.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) : ''}`.replace(/\s+/g, '_');
    let name = base + ext;
    for (let i = 2; used.has(name); i++) name = `${base}-${i}${ext}`;
    used.add(name);
    const nameBytes = enc.encode(name);
    const data = new Uint8Array(await p.blob.arrayBuffer());
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true); local.setUint32(14, crc, true); local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true); local.setUint16(26, nameBytes.length, true);
    parts.push(local, nameBytes, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, nameBytes.length, true); cen.setUint32(42, offset, true);
    central.push(cen, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const cenSize = central.reduce((t, x) => t + (x.byteLength ?? x.length), 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, photos.length, true); end.setUint16(10, photos.length, true);
  end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
