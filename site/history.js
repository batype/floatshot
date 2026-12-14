const $ = id => document.getElementById(id);

export function setupHistory(load, notice) {
  const remember = $('remember');
  const list = $('history');
  const note = $('history-note');
  const clear = $('clear');
  const urls = [];
  let database;
  let generation = 0;
  let pending = Promise.resolve();
  const databaseName = 'FloatShot-local';
  try { remember.checked = localStorage.getItem(databaseName) === 'on'; } catch {}

  function open() {
    if (database) return database;
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('shots', { autoIncrement: true });
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    return database;
  }

  async function render(db) {
    const request = db.transaction('shots').objectStore('shots').getAll();
    const entries = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result.reverse());
      request.onerror = () => reject(request.error);
    });
    list.replaceChildren();
    urls.splice(0).forEach(url => URL.revokeObjectURL(url));
    clear.hidden = entries.length === 0;
    note.hidden = entries.length > 0;
    note.textContent = remember.checked ? '还没有记录，截取或导入图片后将显示在这里。' : '开启后，此浏览器会保留最近 10 张原图。';
    for (const entry of entries) {
      const button = document.createElement('button');
      const img = new Image();
      img.src = URL.createObjectURL(entry.blob);
      urls.push(img.src);
      img.alt = '打开 ' + new Date(entry.time).toLocaleString('zh-CN') + ' 的截图';
      button.title = img.alt;
      button.append(img);
      button.onclick = async () => {
        try {
          const bitmap = await createImageBitmap(entry.blob);
          load(bitmap);
          bitmap.close();
        } catch { notice('无法读取此记录。'); }
      };
      list.append(button);
    }
  }

  function enqueue(operation) {
    pending = pending.then(async () => {
      const db = await open();
      if (operation) {
        await new Promise((resolve, reject) => {
          const transaction = db.transaction('shots', 'readwrite');
          transaction.oncomplete = resolve;
          transaction.onabort = () => reject(transaction.error);
          operation(transaction.objectStore('shots'));
        });
      }
      await render(db);
    }).catch(() => {
      note.hidden = false;
      note.textContent = '本机存储不可用或空间不足，仍可手动保存 PNG。';
      remember.checked = false;
    });
  }
  remember.onchange = () => {
    try { localStorage.setItem(databaseName, remember.checked ? 'on' : 'off'); } catch {}
    enqueue();
  };
  clear.onclick = () => {
    if (!confirm('删除此浏览器中的所有 FloatShot 截图记录？')) return;
    generation++;
    enqueue(store => store.clear());
  };
  enqueue();
  return {
    add(image) {
      if (!remember.checked) return;
      const current = generation;
      const time = Date.now();
      image.toBlob(blob => {
        if (!blob || current !== generation) return;
        enqueue(store => {
          store.add({ blob, time });
          const keys = store.getAllKeys();
          keys.onsuccess = () => keys.result.slice(0, -10).forEach(key => store.delete(key));
        });
      }, 'image/png');
    },
  };
}
