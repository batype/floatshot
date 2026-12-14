const $ = id => document.getElementById(id);

export function createEditor(onChange) {
  const image = $('canvas');
  const ctx = image.getContext('2d');
  const undo = [];
  let tool = 'crop';
  let drag = null;
  let ready = false;

  function show(source) {
    image.width = source.width;
    image.height = source.height;
    ctx.drawImage(source, 0, 0);
  }

  function refresh() {
    $('empty').hidden = true;
    image.hidden = $('tools').hidden = $('caption').hidden = false;
    $('size').textContent = image.width + ' × ' + image.height + ' px';
    $('hint').textContent = tool === 'crop' ? '拖动框选，松开裁剪' : '拖动画笔进行标注';
    $('undo').disabled = !undo.length;
    onChange();
  }

  function position(e) {
    const rect = image.getBoundingClientRect();
    return {
      x: Math.round(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * image.width),
      y: Math.round(Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)) * image.height),
    };
  }

  function selection(e) {
    const { x, y } = position(e);
    return [Math.min(drag.x, x), Math.min(drag.y, y), Math.abs(x - drag.x), Math.abs(y - drag.y)];
  }

  image.onpointerdown = e => {
    if (drag || e.button !== 0) return;
    image.setPointerCapture(e.pointerId);
    const before = document.createElement('canvas');
    before.width = image.width;
    before.height = image.height;
    before.getContext('2d').drawImage(image, 0, 0);
    drag = { ...position(e), before, id: e.pointerId, tool };
    ctx.lineWidth = Math.max(2, image.width / image.getBoundingClientRect().width * 3);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(drag.x, drag.y);
  };
  image.onpointermove = e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.tool === 'draw') {
      const point = position(e);
      ctx.strokeStyle = '#ff473d';
      ctx.lineTo(point.x, point.y);
      ctx.stroke();
    } else {
      const area = selection(e);
      if (!area[2] || !area[3]) return;
      ctx.clearRect(0, 0, image.width, image.height);
      ctx.drawImage(drag.before, 0, 0);
      ctx.fillStyle = '#10272180';
      ctx.fillRect(0, 0, image.width, image.height);
      ctx.clearRect(...area);
      ctx.drawImage(drag.before, ...area, ...area);
      ctx.strokeStyle = '#fff';
      ctx.strokeRect(...area);
    }
  };
  image.onpointerup = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const previous = drag.before;
    const [x, y, w, h] = selection(e);
    const crop = drag.tool === 'crop';
    drag = null;
    if (crop && (w < 3 || h < 3)) return show(previous);
    if (crop) {
      image.width = w;
      image.height = h;
      ctx.drawImage(previous, x, y, w, h, 0, 0, w, h);
    }
    undo.push(previous);
    while (undo.length > 1 && (undo.length > 12 || undo.reduce((sum, c) => sum + c.width * c.height, 0) > 28000000)) undo.shift();
    refresh();
  };
  function cancel() {
    if (!drag) return;
    show(drag.before);
    drag = null;
  }
  image.onlostpointercapture = cancel;
  window.addEventListener('keydown', e => { if (e.key === 'Escape') cancel(); });
  $('undo').onclick = () => {
    cancel();
    if (undo.length) show(undo.pop());
    refresh();
  };
  const choices = document.querySelectorAll('[data-tool]');
  for (const button of choices) {
    button.onclick = () => {
      tool = button.dataset.tool;
      choices.forEach(choice => choice.setAttribute('aria-pressed', choice === button));
      refresh();
    };
  }
  return {
    image,
    get ready() { return ready; },
    load(source) {
      drag = null;
      ready = true;
      undo.length = 0;
      show(source);
      refresh();
    },
  };
}
