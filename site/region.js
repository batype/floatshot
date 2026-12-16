// Only the returned rectangle is eligible for history, editing and export.
export function cropFrame(frame, { x, y, width, height }) {
  const result = document.createElement('canvas');
  result.width = width;
  result.height = height;
  result.getContext('2d').drawImage(frame, x, y, width, height, 0, 0, width, height);
  return result;
}

export async function selectRegion(win, frame, options) {
  if (window.floatshot && await window.floatshot.hasMonitor() && !options.signal.aborted) {
    const overlay = window.open('about:blank', 'floatshot-region', 'popup');
    if (overlay) {
      try {
        const style = overlay.document.createElement('link');
        style.rel = 'stylesheet';
        style.href = new URL('./style.css', location.href).href;
        overlay.document.head.append(style);
        overlay.document.body.className = 'desktop-region';
        return await pick(overlay, frame, options, true);
      } finally {
        if (!overlay.closed) overlay.close();
      }
    }
  }
  if (options.signal.aborted) return null;
  return pick(win, frame, options, false);
}

function pick(win, frame, { changed, stop, signal }, fullscreen) {
  const doc = win.document;
  const dialog = doc.importNode(document.getElementById('picker').content.firstElementChild, true);
  const box = dialog.querySelector('.selection');
  const hint = dialog.querySelector('.region-info');
  const end = dialog.querySelector('.region-stop');
  const { width: sourceWidth, height: sourceHeight } = frame;
  const prompt = changed ? '画面尺寸已变，请重新框选' : '拖动框选，松开截图';
  hint.textContent = prompt;
  end.hidden = !stop;
  end.onclick = stop;
  dialog.querySelector('.region-frame').prepend(frame);
  doc.body.append(dialog);
  let start;
  const small = !fullscreen && win !== window && win.innerHeight < 330;
  const previous = [win.outerWidth, win.outerHeight];
  if (small) {
    try { win.resizeTo(760, 510); } catch { /* The user can resize the window manually. */ }
  }

  function point(event) {
    const rect = frame.getBoundingClientRect();
    const unit = n => Math.max(0, Math.min(1, n));
    return {
      x: Math.round(unit((event.clientX - rect.left) / rect.width) * sourceWidth),
      y: Math.round(unit((event.clientY - rect.top) / rect.height) * sourceHeight),
    };
  }

  function area(event) {
    const { x, y } = point(event);
    return {
      x: Math.min(start.x, x), y: Math.min(start.y, y),
      width: Math.abs(start.x - x), height: Math.abs(start.y - y),
      sourceWidth, sourceHeight,
    };
  }

  function reset() {
    start = null;
    box.hidden = true;
    hint.textContent = prompt;
  }

  return new Promise(resolve => {
    function finish(rect) {
      signal.removeEventListener('abort', cancel);
      win.removeEventListener('pagehide', cancel);
      dialog.close();
      dialog.remove();
      if (small && !win.closed) {
        try { win.resizeTo(...previous); } catch { /* Manual sizing is still available. */ }
      }
      resolve(rect);
    }
    const cancel = () => finish(null);
    signal.addEventListener('abort', cancel, { once: true });
    win.addEventListener('pagehide', cancel, { once: true });
    dialog.oncancel = event => { event.preventDefault(); cancel(); };
    dialog.querySelector('.region-cancel').onclick = cancel;
    frame.onpointerdown = event => {
      if (start || event.button !== 0) return;
      frame.setPointerCapture(event.pointerId);
      start = { ...point(event), id: event.pointerId };
    };
    frame.onpointermove = event => {
      if (start?.id !== event.pointerId) return;
      const { x, y, width, height } = area(event);
      Object.assign(box.style, {
        left: x / sourceWidth * 100 + '%', top: y / sourceHeight * 100 + '%',
        width: width / sourceWidth * 100 + '%', height: height / sourceHeight * 100 + '%',
      });
      box.hidden = false;
      hint.textContent = width + ' × ' + height + ' px';
    };
    frame.onlostpointercapture = reset;
    frame.onpointerup = event => {
      if (start?.id !== event.pointerId) return;
      const rect = area(event);
      if (rect.width < 3 || rect.height < 3) return reset();
      finish(rect);
    };
    dialog.showModal();
    if (fullscreen) window.floatshot.showOverlay();
  });
}
