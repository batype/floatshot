const cancel = () => window.picker.select(null);
document.getElementById('cancel').onclick = cancel;
window.addEventListener('keydown', event => { if (event.key === 'Escape') cancel(); });
window.picker.receive(items => {
  const loading = document.getElementById('loading');
  loading.hidden = items.length > 0;
  loading.textContent = '没有可用画面。请检查系统截图权限，或恢复已最小化的应用窗口。';
  for (const { id, name, preview, primary } of items) {
    const group = document.getElementById(id.startsWith('screen:') ? 'monitors' : 'windows');
    group.parentElement.hidden = false;
    const item = document.createElement('button');
    const img = document.createElement('img');
    img.src = preview;
    img.alt = '';
    item.title = name;
    item.textContent = (primary ? '主屏 · ' : '') + name;
    item.prepend(img);
    item.onclick = () => window.picker.select(id);
    group.append(item);
  }
});
