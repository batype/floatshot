const { app, BrowserWindow, Menu, systemPreferences, clipboard, ClipboardItem, desktopCapturer, dialog, ipcMain, screen, session, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { setTimeout: delay } = require('node:timers/promises');

const { currentDisplay, findSource, placePin } = require('./display.cjs');
const site = path.join(__dirname, app.isPackaged ? 'site' : '../site');
const mac = process.platform === 'darwin';
const icon = mac ? undefined : path.join(__dirname, 'floatshot.ico');
const screenSettings = () => shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
const preferences = { sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false };
const repository = 'https://github.com/batype/floatshot';
const web = 'https://batype.github.io/floatshot/';
let main, floating, picker, overlay, displayId;
let intent;
let captureIssue = '';
// Windows reports 'granted' even when the current desktop is unavailable.
const screenAccess = () => mac ? systemPreferences.getMediaAccessStatus('screen') : 'unknown';
const blockedOnMac = () => mac && screenAccess() !== 'granted';
const detached = new Map();
let concealed = [];
let restoreTimer;

function lock(win) {
  if (!mac) win.removeMenu();
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

function trusted(frame) {
  return !!frame && [main, floating].some(w => w && !w.isDestroyed() && frame === w.webContents.mainFrame);
}

function monitor() {
  return screen.getAllDisplays().find(d => String(d.id) === displayId);
}

function restore() {
  clearTimeout(restoreTimer);
  for (const win of concealed) {
    if (!win.isDestroyed() && !win.isMinimized()) win.showInactive();
  }
  concealed = [];
}

function register(name, fn) {
  ipcMain.handle(name, (event, ...args) => {
    if (!trusted(event.senderFrame)) throw new Error('Invalid sender');
    return fn(...args);
  });
}

function registerActions() {
  register('screen-access', () => ({
    state: screenAccess(), version: app.getVersion(), issue: captureIssue,
  }));
  if (mac) {
    register('screen-settings', screenSettings);
    register('reveal-app', () => shell.showItemInFolder(path.resolve(process.execPath, '../../..')));
  }
  if (process.platform === 'win32') register('probe-display', async () => {
    const id = currentDisplay(screen);
    try {
      const sources = await desktopCapturer.getSources({types:['screen'], thumbnailSize:{width:0,height:0}});
      const displays = screen.getAllDisplays();
      if (!findSource(id, displays, sources)) return {issue: 'no-display'};
      const display = displays.find(d => String(d.id) === id);
      return {count: displays.length, scale: Math.round(display.scaleFactor * 100)};
    } catch {
      return {issue: 'unavailable'};
    }
  });
  register('workspace', () => {
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
  });
  register('pin-action', (name, action) => {
    const win = detached.get(name);
    if (!win || win.isDestroyed()) return;
    if (action === 'close') return win.close();
    if (action === 'hide') {
      concealed = concealed.filter(item => item !== win);
      win.hide();
    } else if (action === 'show' || action === 'focus') {
      if (win.isMinimized()) win.restore();
      if (action === 'focus') {
        win.show();
        win.focus();
      } else win.showInactive();
    }
  });
  register('capture-target', (manual, previous) => {
    // Resolve before any window is hidden or the user moves the pointer.
    captureIssue = '';
    const target = manual ? 'manual' : currentDisplay(screen);
    intent = target === previous ? null : { target, time: Date.now() };
    if (!manual) displayId = target;
    return target;
  });
  register('prepare-frame', async () => {
    if (!displayId) return;
    if (!monitor()) {
      captureIssue = 'no-display';
      throw new Error('Display disconnected');
    }
    restore();
    concealed = [main, floating, ...detached.values()].filter(w => w && !w.isDestroyed() && w.isVisible() && !w.isMinimized());
    restoreTimer = setTimeout(restore, 12000);
    for (const win of concealed) win.hide();
    await delay(160);
  });
  register('restore', restore);
  register('has-monitor', () => !!monitor());
  register('show-overlay', () => {
    if (overlay && !overlay.isDestroyed()) {
      // A maximized window is limited to the work area above the taskbar.
      // Enter native fullscreen on the chosen display before accepting a drag.
      const display = monitor();
      if (display) overlay.setBounds(display.bounds);
      // A macOS fullscreen transition would move the frozen desktop to a new Space.
      if (mac) overlay.setSimpleFullScreen(true);
      else overlay.setFullScreen(true);
      overlay.show();
      overlay.focus();
    }
  });
  register('cancel-picker', () => {
    intent = null;
    picker?.close();
  });
  register('copy-png', data => {
    const image = new Blob([png(data)], { type: 'image/png' });
    return clipboard.write([new ClipboardItem({ 'image/png': image })]);
  });
  register('save-png', async data => {
    const bytes = png(data);
    const owner = BrowserWindow.getFocusedWindow() || main;
    const { canceled, filePath } = await dialog.showSaveDialog(owner, {
      title: '保存截图', defaultPath: 'FloatShot-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png',
      filters: [{ name: 'PNG 图片', extensions: ['png'] }],
    });
    if (canceled || !filePath) return false;
    if (path.extname(filePath).toLowerCase() !== '.png') throw new Error('Use PNG');
    await fs.writeFile(filePath, bytes);
    return true;
  });
}

function png(data) {
  if (!(data instanceof Uint8Array) || data.length > 256 * 1024 * 1024) throw new Error('Invalid file');
  const bytes = Buffer.from(data);
  if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('Invalid PNG');
  return bytes;
}

function handleWindows() {
  main.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url === repository || url === web) shell.openExternal(url).catch(() => {});
    if (url !== 'about:blank') return { action: 'deny' };
    const options = { alwaysOnTop: true, icon, autoHideMenuBar: true, webPreferences: preferences };
    if (frameName === 'floatshot-panel' && !floating) {
      return { action: 'allow', overrideBrowserWindowOptions: {
        ...options, title: 'FloatShot', minWidth: 340, minHeight: 205, useContentSize: true,
      }};
    }
    if (/^floatshot-pin-\d+$/.test(frameName) && !detached.has(frameName) && detached.size < 10) {
      return { action: 'allow', overrideBrowserWindowOptions: {
        ...options, title: 'FloatShot · 贴图', minWidth: 212, minHeight: 124, useContentSize: true,
        show: false, backgroundColor: '#17211f',
      }};
    }
    const display = monitor();
    if (frameName === 'floatshot-region' && !overlay && display) {
      return { action: 'allow', overrideBrowserWindowOptions: {
        ...options, ...display.bounds, frame: false, skipTaskbar: true, resizable: true,
        fullscreenable: true, hasShadow: false, show: false, backgroundColor: '#10201e',
      }};
    }
    return { action: 'deny' };
  });
  main.webContents.on('did-create-window', (win, { frameName }) => {
    lock(win);
    if (mac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    if (frameName === 'floatshot-panel') {
      floating = win;
      win.on('closed', () => { floating = null; });
    } else if (frameName.startsWith('floatshot-pin-')) {
      const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
      const occupied = [...detached.values(), floating].filter(w => w && !w.isDestroyed() && w.isVisible());
      win.setPosition(...placePin(area, win.getBounds(), occupied.map(w => w.getBounds())));
      detached.set(frameName, win);
      win.on('closed', () => detached.delete(frameName));
      win.show();
    } else {
      overlay = win;
      win.on('closed', () => { overlay = null; });
      win.setAlwaysOnTop(true, 'screen-saver');
    }
  });
}

function chooseSource(request, callback) {
  if (picker || !trusted(request.frame) || !request.videoRequested || request.audioRequested) return callback(null);
  const plan = intent;
  intent = null;
  if (!plan || Date.now() - plan.time > 5000) return callback(null);
  if (plan.target !== 'manual') {
    // On a user's first click macOS can list displays without asking for pixels.
    // Request a minimal preview so the OS can present its normal permission flow.
    const size = blockedOnMac() ? 2 : 0;
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: size, height: size } })
      .then(sources => findSource(plan.target, screen.getAllDisplays(), sources))
      .then(choice => {
        if (!choice) captureIssue = 'no-display';
        const allowed = !blockedOnMac();
        callback(allowed && choice && trusted(request.frame) ? { video: choice } : null);
      }, () => {
        captureIssue = 'unavailable';
        callback(null);
      });
    return;
  }
  const win = picker = new BrowserWindow({
    width: 760, height: 555, minWidth: 460, minHeight: 340, title: '选择截图来源',
    alwaysOnTop: true, icon, backgroundColor: '#f5f8f7',
    webPreferences: { ...preferences, preload: path.join(__dirname, 'picker-preload.cjs') },
  });
  lock(win);
  if (mac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  const denied = blockedOnMac;
  const unavailable = () => {
    captureIssue = 'unavailable';
    if (!win.isDestroyed()) win.webContents.send('sources', [], denied());
  };
  let sources = [];
  let choice;
  function select(event, id) {
    if (event.senderFrame !== win.webContents.mainFrame) return;
    if (mac && id === 'settings') screenSettings().catch(() => {});
    choice = sources.find(item => item.id === id);
    win.close();
  }
  ipcMain.on('select-source', select);
  win.once('closed', () => {
    ipcMain.removeListener('select-source', select);
    picker = null;
    if (!choice && !captureIssue) captureIssue = 'cancel';
    displayId = choice?.id.startsWith('screen:') ? choice.display_id : null;
    if (!displayId && choice?.id.startsWith('screen:') && screen.getAllDisplays().length === 1) {
      displayId = String(screen.getPrimaryDisplay().id);
    }
    callback(choice && trusted(request.frame) ? { video: choice } : null);
  });
  win.loadFile(path.join(__dirname, 'picker.html')).then(async () => {
    const all = await desktopCapturer.getSources({ types: ['screen','window'], thumbnailSize: {width: 320, height: 190} });
    if (win.isDestroyed()) return;
    if (denied()) return unavailable();
    const own = new Set(BrowserWindow.getAllWindows().map(item => item.getMediaSourceId().split(':')[1]));
    sources = all.filter(s => s.id.startsWith('screen:') || !own.has(s.id.split(':')[1]));
    win.webContents.send('sources', sources.map(s => ({
      id: s.id, name: s.name, preview: s.thumbnail.toDataURL(),
      primary: s.display_id === String(screen.getPrimaryDisplay().id),
    })));
  }).catch(unavailable);
}

app.whenReady().then(() => {
  if (mac) {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'FloatShot', submenu: [
        { role: 'about', label: '关于 FloatShot' },
        { label: '打开录屏权限设置…', click: () => screenSettings().catch(() => {}) },
        { type: 'separator' }, { role: 'hide', label: '隐藏 FloatShot' },
        { role: 'quit', label: '退出 FloatShot' },
      ] },
      { label: '编辑', submenu: [
        { role: 'copy', label: '复制' }, { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ] },
      { label: '窗口', submenu: [
        { role: 'minimize', label: '最小化' }, { role: 'zoom', label: '缩放' },
        { role: 'close', label: '关闭窗口' }, { role: 'front', label: '前置全部窗口' },
      ] },
    ]));
  } else app.setAppUserModelId('io.github.batype.floatshot');
  session.defaultSession.setDisplayMediaRequestHandler(chooseSource);
  main = new BrowserWindow({
    width: 1180, height: 830, minWidth: 780, minHeight: 560, icon, backgroundColor: '#f5f8f7',
    webPreferences: { ...preferences, preload: path.join(__dirname, 'preload.cjs') },
  });
  lock(main);
  handleWindows();
  registerActions();
  main.on('closed', () => {
    for (const win of BrowserWindow.getAllWindows()) win.destroy();
  });
  main.loadFile(path.join(site, 'index.html'));
});
app.on('window-all-closed', () => app.quit());
