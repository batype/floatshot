const paths = {
  pin: 'M14 3l7 7-2 2-2-1-5 5v3l-7-7h3l5-5-1-2zM8.5 15.5 3 21',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 17h.01',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 11v6M12 7h.01',
  shield: 'M12 2 3.5 5v6q0 7 8.5 11 8.5-4 8.5-11V5ZM8 12l3 3 5-6',
  image: 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l5-5 4 4 4-5 5 6M15 7a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  upload: 'M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5',
  download: 'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',
  float: 'M8 19H4q-2 0-2-2V6q0-2 2-2h15q2 0 2 2v3M11 12h11v8H11zM6 8l3 3M6 11V8h3',
  camera: 'M3 7h4l2-3h6l2 3h4q1 0 1 1v11q0 1-1 1H3q-1 0-1-1V8q0-1 1-1ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  stop: 'M6 6h12v12H6z',
  clock: 'M3 11a9 9 0 1 1 2.3 7M3 5v6h5m4-4v5l3 2',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  pen: 'M3 21l4-1L21 6l-3-3L4 17zM14 7l3 3',
  crop: 'M6 2v16h16M2 6h16v16',
  undo: 'M9 5l-6 6 6 6M3 11h11q7 0 7 8',
  x: 'M5 5l14 14M5 19 19 5',
  github: 'M9 22v-3c-4 1-4-2-6-2.5M15 22v-4a4 4 0 0 0-1-3c3.6-.3 7-1.7 7-7a5 5 0 0 0-1.5-3.3A5 5 0 0 0 19 1.8C17.7 2 16 3 15 3.6a14 14 0 0 0-6 0C8 3 6.3 2 5 1.8a5 5 0 0 0-.5 2.9A5 5 0 0 0 3 8c0 5.3 3.4 6.7 7 7a4 4 0 0 0-1 3',
};

export function decorate(root) {
  root.querySelectorAll('[data-icon]').forEach(icon => {
    icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + paths[icon.dataset.icon] + '"/></svg>';
  });
}

export function drawLandscape(canvas) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  let seed = 175;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#79cfc8');
  sky.addColorStop(.49, '#ffedbf');
  sky.addColorStop(1, '#f5c79c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#fff9d8';
  ctx.beginPath();
  ctx.arc(517, 160, 59, 0, 2 * Math.PI);
  ctx.fill();
  const layers = [
    ['#9dc6ac', 195, 46, 2.8], ['#69b4a1', 237, 60, 1.6],
    ['#419b91', 267, 55, 3.9], ['#217e77', 323, 61, .8],
    ['#0e615e', 377, 56, 5.3], ['#104b4a', 418, 54, 3],
  ];
  for (const [color, level, depth, phase] of layers) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, height);
    let roughness = 0;
    for (let x = 0; x <= width; x++) {
      roughness = roughness * .97 + (random() - .5) * 3;
      const y = level + depth * Math.sin(x / 175 + phase) + 15 * Math.cos(x / 58 + phase) + roughness;
      ctx.lineTo(x, y);
      if (level > 310 && random() < .16) {
        const h = (level - 290) * (.09 + random() * .28);
        ctx.lineTo(x + h * .21, y - h);
        ctx.lineTo(x + h * .42, y + 2);
      }
    }
    ctx.lineTo(width, height);
    ctx.fill();
  }
  ctx.strokeStyle = '#386c65';
  ctx.lineWidth = 3;
  for (const [x,y,s] of [[291,121,17],[339,106,11],[372,134,9]]) {
    ctx.beginPath();
    ctx.moveTo(x-s,y-5);
    ctx.quadraticCurveTo(x-3,y-6,x,y+4);
    ctx.quadraticCurveTo(x+4,y-6,x+s,y-7);
    ctx.stroke();
  }
  const pixels = ctx.getImageData(0, 0, width, height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const delta = (random() - .5) * 15;
    for (let c = 0; c < 3; c++) pixels.data[i + c] += delta;
  }
  ctx.putImageData(pixels, 0, 0);
}
