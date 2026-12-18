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
    tile.querySelector('.expand').onclick = () => {
      enlarged = enlarged === tile ? null : tile;
      layout();
    };
    tile.querySelector('.copy-pin').onclick = () => copy(win, blob, report);
    tile.querySelector('.unpin').onclick = () => {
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
      for (const { url } of pins.values()) {
        URL.revokeObjectURL(url);
      }
      pins.clear();
      win.clearTimeout(timeout);
    },
  };
}
