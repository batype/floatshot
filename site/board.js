import { decorate } from './art.js';

const maxPins = 10;

export function createBoard(win, copy) {
  const doc = win.document;
  const board = doc.getElementById('board');
  const tiles = doc.getElementById('tiles');
  const toggle = doc.getElementById('toggle-tools');
  const status = doc.getElementById('pin-status');
  const pins = new Map();
  let enlarged = null;
  let nextPin = 0;
  let timeout;

  function focusMode(enabled) {
    doc.body.classList.toggle('focus-mode', enabled);
    toggle.setAttribute('aria-pressed', enabled);
    toggle.textContent = enabled ? '显示工具' : '只看贴图';
  }

  function layout() {
    const count = pins.size;
    board.hidden = !count;
    if (!count) focusMode(false);
    doc.getElementById('pin-count').textContent = '已固定 ' + count + ' 张';
    tiles.dataset.count = enlarged ? 1 : count;
    let index = 0;
    for (const { tile } of pins.values()) {
      index++;
      tile.hidden = !!enlarged && enlarged !== tile;
      const button = tile.querySelector('.expand');
      button.setAttribute('aria-pressed', enlarged === tile);
      button.title = enlarged === tile ? '返回平铺' : '放大查看';
      button.setAttribute('aria-label', button.title + '，第 ' + index + ' 张');
    }
  }

  function report(text) {
    win.clearTimeout(timeout);
    status.textContent = text;
    timeout = win.setTimeout(() => { status.textContent = ''; }, 2500);
  }

  toggle.onclick = () => focusMode(!doc.body.classList.contains('focus-mode'));
  win.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (enlarged) {
      enlarged = null;
      layout();
    } else focusMode(false);
  });

  function add(blob) {
    if (pins.has(blob)) {
      enlarged = null;
      layout();
      pins.get(blob).tile.scrollIntoView({ block: 'nearest' });
      return '这张原图已固定。';
    }
    if (pins.size >= maxPins) return '最多固定 10 张，请先移除一张。';
    const tile = doc.importNode(document.getElementById('tile').content.firstElementChild, true);
    decorate(tile);
    const url = URL.createObjectURL(blob);
    tile.querySelector('img').src = url;
    const pin = { tile, url };
    if (window.floatshot) {
      const pop = doc.createElement('button');
      pop.className = 'pop-pin';
      pop.title = '独立置顶';
      pop.setAttribute('aria-label', pop.title);
      pop.innerHTML = '<i data-icon="float"></i>';
      decorate(pop);
      tile.querySelector('.tile-actions').prepend(pop);
      const name = 'floatshot-pin-' + ++nextPin;
      pop.onclick = () => {
        if (pin.popup && !pin.popup.closed) return pin.popup.focus();
        const thumb = tile.querySelector('img');
        const ratio = thumb.naturalWidth / thumb.naturalHeight || 1;
        const width = Math.min(560, Math.max(200, Math.round(420 * ratio)));
        const height = Math.max(110, Math.min(560, Math.round(width / ratio)));
        const popup = window.open('about:blank', name, 'popup,width=' + width + ',height=' + height);
        if (!popup) return report('无法打开贴图。');
        pin.popup = popup;
        const pane = popup.document;
        pane.title = 'FloatShot · 独立贴图';
        pane.head.append(doc.querySelector('link[rel=stylesheet]').cloneNode());
        pane.body.className = 'single-pin';
        const photo = pane.createElement('img');
        photo.src = url;
        photo.alt = '固定截图';
        pane.body.append(photo);
        const button = pane.createElement('button');
        button.textContent = '复制';
        button.onclick = () => copy(popup, blob, message => {
          button.textContent = message;
          popup.setTimeout(() => { button.textContent = '复制'; }, 1600);
        });
        pane.body.append(button);
        popup.addEventListener('keydown', e => { if (e.key === 'Escape') popup.close(); });
      };
    }
    tile.querySelector('.expand').onclick = () => {
      enlarged = enlarged === tile ? null : tile;
      layout();
    };
    tile.querySelector('.copy-pin').onclick = () => copy(win, blob, report);
    tile.querySelector('.unpin').onclick = () => {
      pin.popup?.close();
      URL.revokeObjectURL(url);
      pins.delete(blob);
      tile.remove();
      enlarged = null;
      layout();
    };
    pins.set(blob, pin);
    tiles.append(tile);
    enlarged = null;
    layout();
    if (pins.size === 1 && win.innerHeight < 340) {
      try { win.resizeTo(Math.max(530, win.outerWidth), 490); } catch {
        // The browser may require manual resizing when pinning from the main page.
      }
    }
    tile.scrollIntoView({ block: 'nearest' });
    return '桌面已固定 ' + pins.size + ' 张截图。';
  }

  return {
    add,
    dispose() {
      for (const { url, popup } of pins.values()) {
        popup?.close();
        URL.revokeObjectURL(url);
      }
      pins.clear();
      win.clearTimeout(timeout);
    },
  };
}
