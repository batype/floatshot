import { decorate } from './art.js';

const $ = id => document.getElementById(id);

export function createDesktopPins(desktop, copy, save) {
  const pins = new Map();
  let serial = 0;
  const list = $('pin-list');
  const menu = $('pin-menu');
  const toggle = $('pin-visibility');
  $('pin-manager').hidden = false;

  function update() {
    $('pin-total').textContent = pins.size;
    $('pin-empty').hidden = !!pins.size;
    toggle.hidden = !pins.size;
    toggle.textContent = [...pins.values()].some(p => !p.hidden) ? '全部隐藏' : '全部显示';
  }

  function act(pin, action) {
    if (action !== 'close') pin.hidden = action === 'hide';
    pin.item.classList.toggle('muted', pin.hidden);
    pin.item.querySelector('.locate span').textContent = pin.hidden ? '显示' : '定位';
    desktop.pinAction(pin.name, action);
  }

  toggle.onclick = () => {
    const hide = [...pins.values()].some(p => !p.hidden);
    for (const pin of pins.values()) act(pin, hide ? 'hide' : 'show');
    update();
  };

  function remove(pin) {
    if (!pins.delete(pin.name)) return;
    pin.item.remove();
    URL.revokeObjectURL(pin.url);
    update();
  }

  async function add(blob) {
    if (pins.size >= 10) return '最多同时置顶 10 张，请先关闭一张。';
    const url = URL.createObjectURL(blob);
    let win;
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      if (pins.size >= 10) {
        URL.revokeObjectURL(url);
        return '最多同时置顶 10 张，请先关闭一张。';
      }
      const w = img.naturalWidth, h = img.naturalHeight;
      const scale = Math.min(1, 560 / w, 440 / h);
      const label = '贴图 ' + ++serial;
      const name = 'floatshot-pin-' + serial;
      const width = Math.max(212, Math.round(w * scale));
      const height = Math.max(124, Math.round(h * scale));
      win = window.open('about:blank', name, 'popup,width=' + width + ',height=' + height);
      if (!win) throw new Error('Window unavailable');
      const doc = win.document;
      doc.title = label + ' · ' + w + ' × ' + h;
      doc.documentElement.lang = 'zh-CN';
      const sheet = doc.createElement('link');
      sheet.rel = 'stylesheet';
      sheet.href = new URL('./style.css', location.href).href;
      doc.head.append(sheet);
      doc.body.className = 'single-pin';
      doc.body.append(doc.importNode($('pin-view').content, true));
      decorate(doc);
      const photo = doc.querySelector('img');
      photo.src = url;
      photo.alt = label;
      setupView(win, blob, copy, save, w, h);

      const item = $('pin-entry').content.firstElementChild.cloneNode(true);
      const pin = { name, item, url, hidden: false };
      decorate(item);
      item.querySelector('img').src = url;
      item.querySelector('b').textContent = label;
      item.querySelector('small').textContent = w + ' × ' + h;
      item.querySelector('.locate').onclick = () => {
        act(pin, 'focus');
        update();
        menu.hidePopover();
      };
      item.querySelector('.remove').setAttribute('aria-label', '关闭' + label);
      item.querySelector('.remove').onclick = () => act(pin, 'close');
      win.addEventListener('pagehide', () => remove(pin), { once: true });
      pins.set(name, pin);
      list.prepend(item);
      update();
      return label + ' 已独立置顶。';
    } catch (error) {
      win?.close();
      URL.revokeObjectURL(url);
      throw error;
    }
  }
  return { add };
}

function setupView(win, blob, copy, save, width, height) {
  const doc = win.document;
  const frame = doc.querySelector('.pin-frame');
  const photo = frame.querySelector('img');
  const zoom = doc.querySelector('.zoom-pin');
  const status = doc.querySelector('[role=status]');
  let timer, drag;
  function report(text) {
    win.clearTimeout(timer);
    status.textContent = text;
    timer = win.setTimeout(() => { status.textContent = ''; }, 2200);
  }
  function toggleZoom(event) {
    const bounds = photo.getBoundingClientRect();
    // Ignore the letterbox margins when centering a zoom on the clicked pixel.
    const fit = Math.min(bounds.width / width, bounds.height / height);
    const x = event ? (event.clientX - bounds.left - bounds.width / 2) / fit : 0;
    const y = event ? (event.clientY - bounds.top - bounds.height / 2) / fit : 0;
    const actual = frame.classList.toggle('actual');
    zoom.textContent = actual ? '适应' : '1:1';
    zoom.title = actual ? '适应窗口' : '原始尺寸';
    zoom.setAttribute('aria-pressed', actual);
    if (actual) frame.scrollTo(x + (width - frame.clientWidth) / 2, y + (height - frame.clientHeight) / 2);
  }
  photo.ondblclick = toggleZoom;
  photo.onpointerdown = e => {
    if (e.button || !frame.classList.contains('actual')) return;
    photo.setPointerCapture(e.pointerId);
    drag = { x: e.clientX + frame.scrollLeft, y: e.clientY + frame.scrollTop };
  };
  photo.onpointermove = e => {
    if (drag) frame.scrollTo(drag.x - e.clientX, drag.y - e.clientY);
  };
  photo.onlostpointercapture = () => { drag = null; };
  zoom.onclick = () => toggleZoom();
  doc.querySelector('.copy-pin').onclick = () => copy(win, blob, report);
  doc.querySelector('.save-pin').onclick = () => save(win, blob, report);
  doc.querySelector('.unpin').onclick = () => win.close();
  win.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (frame.classList.contains('actual')) toggleZoom();
      else win.close();
    }
  });
}
