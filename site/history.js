import { decorate } from './art.js';

const $ = id => document.getElementById(id);
const databaseName = 'FloatShot-local';
const limit = 10;
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

async function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('shots', { autoIncrement: true });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

// Cursor keys also identify screenshots saved by the first release.
function readRecords(db, change) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('shots', change ? 'readwrite' : 'readonly');
    const store = transaction.objectStore('shots');
    const records = [];
    if (change) change(store);
    const request = store.openCursor(null, 'prev');
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (records.length < limit) records.push({ ...cursor.value, key: cursor.key });
      else if (change) cursor.delete();
      cursor.continue();
    };
    transaction.oncomplete = () => resolve(records);
    transaction.onabort = () => reject(transaction.error);
  });
}

export function setupHistory({ load, copy, save, pin, notice }) {
  const remember = $('remember');
  const list = $('history');
  const viewer = $('viewer');
  const original = $('original');
  const temporary = [];
  let stored = [];
  let entries = [];
  let selected = null;
  let galleryKey = null;
  let floating = null;
  let onGalleryChange;
  let db;
  let pending = Promise.resolve();
  let feedbackTimer;
  try { remember.checked = localStorage.getItem(databaseName) === 'on'; } catch {}

  function feedback(text) {
    clearTimeout(feedbackTimer);
    $('viewer-status').textContent = '';
    $('history-status').textContent = '';
    const status = $(viewer.open ? 'viewer-status' : 'history-status');
    status.textContent = text;
    feedbackTimer = setTimeout(() => { status.textContent = ''; }, 3500);
  }

  function describe(entry) {
    return new Date(entry.time).toLocaleString('zh-CN', { hour12: false });
  }

  function view(entry) {
    selected = entry;
    const index = entries.indexOf(entry);
    $('viewer-status').textContent = '';
    $('position').textContent = (index + 1) + ' / ' + entries.length;
    $('taken').textContent = describe(entry);
    $('dimensions').textContent = '';
    $('previous').disabled = index === 0;
    $('next').disabled = index === entries.length - 1;
    original.src = entry.url;
    if (!viewer.open) viewer.showModal();
  }
  original.onload = () => {
    $('dimensions').textContent = original.naturalWidth + ' × ' + original.naturalHeight + ' px';
  };
  viewer.onclose = () => {
    selected = null;
    original.removeAttribute('src');
  };
  $('previous').onclick = () => view(entries[entries.indexOf(selected) - 1]);
  $('next').onclick = () => view(entries[entries.indexOf(selected) + 1]);
  viewer.onkeydown = event => {
    if (event.key === 'ArrowLeft') $('previous').click();
    if (event.key === 'ArrowRight') $('next').click();
  };
  $('copy-record').onclick = () => copy(window, selected.blob, feedback);
  $('pin-record').onclick = () => pin(selected.blob, feedback);
  $('save-record').onclick = () => save(window, selected.blob, feedback);
  $('delete-record').onclick = () => remove(selected);
  $('edit-record').onclick = async () => {
    const entry = selected;
    try {
      const bitmap = await createImageBitmap(entry.blob);
      try {
        if (viewer.open && entry === selected) {
          viewer.close();
          load(bitmap);
        }
      } finally { bitmap.close(); }
    } catch { feedback('无法打开这张截图。'); }
  };

  function card(entry) {
    const item = $('record').content.firstElementChild.cloneNode(true);
    decorate(item);
    const preview = item.querySelector('.view');
    preview.setAttribute('aria-label', '查看 ' + describe(entry) + ' 的原图');
    preview.onclick = () => view(entry);
    const image = item.querySelector('img');
    image.onload = () => {
      item.querySelector('.resolution').textContent = image.naturalWidth + ' × ' + image.naturalHeight;
    };
    image.src = entry.url;
    const time = item.querySelector('time');
    time.textContent = clock.format(entry.time);
    time.title = describe(entry);
    item.querySelector('.metadata span').textContent = entry.local ? '本机' : '临时';
    item.querySelector('.duplicate').onclick = () => copy(window, entry.blob, feedback);
    item.querySelector('.pin-record').onclick = () => pin(entry.blob, feedback);
    item.querySelector('.download').onclick = () => save(window, entry.blob, feedback);
    item.querySelector('.remove').onclick = () => remove(entry);
    return item;
  }

  function render() {
    const old = entries;
    const selectedIndex = old.indexOf(selected);
    entries = [...temporary, ...stored].sort((a, b) => b.time - a.time);
    for (const entry of entries) {
      entry.url ||= URL.createObjectURL(entry.blob);
    }
    list.replaceChildren(...entries.map(card));
    $('record-count').hidden = !entries.length;
    $('record-count').textContent = entries.length;
    $('clear').hidden = entries.length === 0;
    $('history-note').textContent = window.floatshot && entries.length
      ? (remember.checked ? '本机保留最近 10 张原图。' : '新截图临时保留 10 张，退出后清除。')
      : remember.checked
      ? '本机保留最近 10 张原图。点击缩略图查看，或直接复制。'
      : '新截图临时保留最近 10 张，刷新后清除。开启本机保存可保留后续截图。';
    if (viewer.open) {
      const match = entries.find(entry => entry.key === selected.key);
      if (entries.length) view(match || entries[Math.min(selectedIndex, entries.length - 1)]);
      else viewer.close();
    }
    renderGallery();
    for (const entry of old) {
      if (!entries.includes(entry)) URL.revokeObjectURL(entry.url);
    }
  }

  function enqueue(operation) {
    pending = pending.then(operation).catch(() => {
      feedback('记录操作失败，请检查浏览器存储权限和空间。');
    });
  }

  function keepTemporary(entry) {
    temporary.unshift({ ...entry, key: Symbol() });
    temporary.splice(limit);
  }

  async function sync(change) {
    db ||= await openDatabase();
    const rows = await readRecords(db, change);
    stored = rows.map(row => stored.find(entry => entry.key === row.key) || { ...row, local: true });
  }

  function setPreference(value) {
    remember.checked = value;
    try { localStorage.setItem(databaseName, value ? 'on' : 'off'); } catch {}
  }
  remember.onchange = () => {
    setPreference(remember.checked);
    render();
  };
  function remove(entry) {
    if (!confirm('删除 ' + describe(entry) + ' 的截图记录？')) return;
    enqueue(async () => {
      if (entry.local) await sync(store => store.delete(entry.key));
      else {
        const index = temporary.indexOf(entry);
        if (index < 0) return;
        temporary.splice(index, 1);
      }
      render();
      feedback('记录已删除。');
    });
  }
  $('clear').onclick = () => {
    if (!confirm(window.floatshot ? '清空全部临时和本机记录？已置顶的图片将继续显示。' : '清空本页的临时记录和此浏览器中的全部本机截图记录？')) return;
    enqueue(async () => {
      if (stored.length) await sync(store => store.clear());
      temporary.length = 0;
      render();
      feedback('记录已清空。');
    });
  };
  enqueue(async () => {
    try { await sync(); }
    catch {
      setPreference(false);
      feedback('本机存储暂不可用，可查看本次打开页面后的临时截图。');
    }
    render();
  });

  const mini = id => floating.document.getElementById(id);
  const galleryIndex = () => entries.findIndex(entry => entry.key === galleryKey);
  function renderGallery(navigating = false) {
    if (!floating || floating.closed) return;
    const index = galleryIndex();
    if (index < 0) galleryKey = null;
    mini('records').disabled = entries.length === 0;
    mini('records').setAttribute('aria-expanded', index >= 0);
    mini('records').querySelector('span').textContent = index >= 0 ? '返回' : '记录';
    mini('mini-gallery').hidden = index < 0;
    mini('back').querySelector('span').textContent = index < 0 ? '编辑' : '查看';
    if (index >= 0) {
      mini('mini-image').src = entries[index].url;
      mini('mini-prev').disabled = index === 0;
      mini('mini-next').disabled = index === entries.length - 1;
    } else mini('mini-image').removeAttribute('src');
    onGalleryChange(navigating);
  }
  function selectGallery(index) {
    galleryKey = entries[index]?.key ?? null;
    renderGallery(true);
  }
  return {
    get browsing() { return galleryKey !== null; },
    get position() {
      const index = galleryIndex();
      return index < 0 ? '' : (index + 1) + '/' + entries.length + ' · ' + clock.format(entries[index].time);
    },
    attach(win, onChange) {
      floating = win;
      onGalleryChange = onChange;
      mini('back').onclick = () => {
        if (window.floatshot) window.floatshot.workspace();
        else window.focus();
        if (galleryKey !== null) view(entries[galleryIndex()]);
        else if (viewer.open) viewer.close();
      };
      mini('records').onclick = () => selectGallery(galleryKey === null ? 0 : -1);
      mini('mini-prev').onclick = () => selectGallery(galleryIndex() - 1);
      mini('mini-next').onclick = () => selectGallery(galleryIndex() + 1);
      mini('mini-copy').onclick = () => copy(win, entries[galleryIndex()].blob);
      mini('mini-pin').onclick = () => pin(entries[galleryIndex()].blob);
      mini('mini-save').onclick = () => save(win, entries[galleryIndex()].blob);
      renderGallery();
    },
    detach() {
      floating = null;
      galleryKey = null;
      onGalleryChange = null;
    },
    closeGallery() {
      if (galleryKey !== null) selectGallery(-1);
    },
    add(image) {
      const persist = remember.checked;
      const time = Date.now();
      const encoded = new Promise(resolve => image.toBlob(resolve, 'image/png'));
      enqueue(async () => {
        const blob = await encoded;
        if (!blob) return notice('无法生成此截图的记录。');
        const entry = { time, blob };
        if (persist) {
          try { await sync(store => store.add(entry)); }
          catch {
            setPreference(false);
            keepTemporary(entry);
            feedback('本机保存失败，此截图已临时保留。');
          }
        } else keepTemporary(entry);
        render();
      });
    },
  };
}
