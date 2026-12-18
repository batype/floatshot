import { createDesktopPins } from './pins.js';
import { createBoard } from './board.js';
import { CaptureSession } from './capture.js';
import { createEditor } from './editor.js';
import { setupHistory } from './history.js';
import { decorate, drawLandscape } from './art.js';

const $ = id => document.getElementById(id);
const mode = () => document.querySelector('[name="mode"]:checked').value;
const desktop = window.floatshot;
const desktopPins = desktop && createDesktopPins(desktop, copy, save);
const canFloat = !!desktop || !!window.documentPictureInPicture?.requestWindow;
const canCapture = !!navigator.mediaDevices?.getDisplayMedia;
let floating = null;
let board;
let opening;
let message = '';
let noticeTimer;
let checkScreenAccess;
let windowsFeedback;
const mini = id => floating?.document.getElementById(id);

if (desktop) {
  const pasteKey = desktop.mac ? '⌘ V' : 'Ctrl + V';
  document.title = desktop.mac ? 'FloatShot · Mac 桌面版' : 'FloatShot · Windows 桌面版';
  document.body.classList.add('desktop');
  const heading = document.querySelector('.heading');
  document.querySelector('.preview h2').after(heading.querySelector('span'));
  heading.remove();
  document.querySelector('.placeholder p').textContent = '拖入图片，或按 ' + pasteKey + ' 粘贴';
  document.querySelector('.history h2').after($('history-note'));
  const modeHint = document.createElement('p');
  modeHint.id = 'mode-hint';
  document.querySelector('.choices').after(modeHint);
  $('capture').classList.replace('outline', 'primary');
  $('pip').classList.replace('primary', 'outline');
  document.querySelector('.capture-row').after($('pip'));
  $('tip').textContent = '截取屏幕时自动隐藏工作台、悬浮窗和贴图。置顶图片可从左上角「桌面贴图」找回。';
  $('pin').lastChild.textContent = '独立置顶';
  $('pin-record').lastChild.textContent = '置顶';
  for (const root of [document, $('record').content, $('mini').content]) {
    root.querySelectorAll('[data-pin], #quick-pin, #mini-pin').forEach(button => {
      button.title = '在独立窗口置顶此图';
      button.setAttribute('aria-label', '独立置顶');
    });
  }
  $('mini').content.querySelector('#quick-pin').lastChild.textContent = '置顶';
  const tabs = document.createElement('a');
  tabs.href = 'https://batype.github.io/floatshot/';
  tabs.target = '_blank';
  tabs.rel = 'noopener';
  tabs.className = 'quiet';
  tabs.title = '在默认浏览器打开网页版，选择标签页截图。复制后按 ' + pasteKey + ' 粘贴回工作台。';
  tabs.textContent = '浏览器标签页 ↗';
  document.querySelector('nav').prepend(tabs);
  const guide = $('guide').querySelector('.body');
  if (desktop.windows) {
    const check = document.createElement('button');
    check.className = 'quiet';
    check.textContent = '检测屏幕';
    check.title = '检测当前显示器和系统缩放比例，不保存截图';
    document.querySelector('nav').prepend(check);
    desktop.access().then(({version}) => { document.title = 'FloatShot · Windows 桌面版 ' + version; });
    const warning = document.createElement('section');
    warning.className = 'screen-access';
    warning.hidden = true;
    warning.setAttribute('role', 'status');
    warning.innerHTML = '<strong></strong><p></p><div class="group"><button class="primary">重新检测</button><button>关闭提示</button></div>';
    $('status').after(warning);
    const [retry, dismiss] = warning.querySelectorAll('button');
    dismiss.onclick = () => { warning.hidden = true; };
    windowsFeedback = issue => {
      const details = {
        'no-display': ['找不到当前显示器', '请确认显示器仍已连接，或点「指定来源」手动选择屏幕。'],
        unavailable: ['Windows 未能提供截图来源', '请检查桌面是否锁定、远程会话是否断开。若设备限制截屏，请联系管理员。'],
        unreadable: ['未能读取画面', '请恢复已最小化的目标窗口，或切换到可截取的窗口再试。受保护的画面可能无法截取。'],
        denied: ['Windows 未能开始截图', '可点「指定来源」改选窗口。若设备限制截屏，请联系管理员。'],
      };
      const [title, note] = details[issue] || details.unreadable;
      warning.querySelector('strong').textContent = title;
      warning.querySelector('p').textContent = note;
      warning.hidden = false;
      notice(title + '。');
    };
    check.onclick = retry.onclick = async () => {
      retry.disabled = check.disabled = true;
      try {
        const result = await desktop.probeDisplay();
        if (result.issue) return windowsFeedback(result.issue);
        warning.hidden = true;
        notice('检测到 ' + result.count + ' 块显示器，当前屏幕缩放 ' + result.scale + '%。');
      } catch { windowsFeedback('unavailable'); }
      finally { retry.disabled = check.disabled = false; }
    };
    checkScreenAccess = desktop.access;
  }
  if (desktop.mac) {
    const permission = document.createElement('button');
    permission.className = 'quiet';
    permission.textContent = '录屏权限';
    permission.onclick = () => desktop.settings();
    document.querySelector('nav').prepend(permission);
    const warning = document.createElement('section');
    warning.className = 'screen-access';
    warning.hidden = true;
    warning.innerHTML = '<strong></strong><p></p><div class="group"><button class="primary">打开系统设置</button><button>在访达中显示</button><button>重新检测</button></div>';
    $('status').after(warning);
    const [settings, reveal, retry] = warning.querySelectorAll('button');
    settings.onclick = permission.onclick;
    reveal.onclick = () => desktop.reveal();
    retry.onclick = () => checkScreenAccess().then(({state}) => {
      notice(state === 'granted' ? '已获录屏权限，可以截图。' : '当前版本尚未获授权。若已开启，请退出并重新打开。');
    });
    checkScreenAccess = async () => {
      const result = await desktop.access();
      const { state, version } = result;
      const allowed = state === 'granted';
      const restricted = state === 'restricted';
      const label = allowed ? '已允许' : restricted ? '受限' : '待授权';
      document.title = 'FloatShot · Mac 桌面版 ' + version;
      permission.textContent = '录屏权限 · ' + label;
      warning.hidden = allowed;
      warning.querySelector('strong').textContent = 'FloatShot ' + version + (restricted ? ' 的录屏权限受限' : ' 需要录屏权限');
      warning.querySelector('p').textContent = restricted
        ? '系统限制了屏幕录制。请联系管理员，或导入已有图片。'
        : '在「隐私与安全 → 录屏与系统录音」中允许当前应用。若已开启仍无法截图，请用下方按钮找到当前版本，在系统设置中重新添加它，然后按 ⌘Q 退出并重开。';
      return result;
    };
    window.addEventListener('focus', checkScreenAccess);
    checkScreenAccess();
  }
  guide.querySelector('h3').nextElementSibling.textContent = '点击「开启桌面悬浮窗」后可以最小化工作台。在悬浮窗中点击「编辑」返回工作台。关闭工作台会结束会话并关闭贴图。';
  guide.querySelectorAll('h3')[1].nextElementSibling.textContent = '点击截图或框选时，直接截取鼠标所在的显示器。「指定来源」可单独选择其他显示器或应用窗口。截取显示器时，工作台、悬浮窗和贴图会临时隐藏。需要浏览器单个标签页时，点「浏览器标签页」打开网页版，截图后复制并按 ' + pasteKey + ' 粘贴回桌面版。两端的本机记录独立保存。';
  guide.querySelectorAll('h3')[2].nextElementSibling.nextElementSibling.textContent = '连续模式下，点「截取选区」可重复截取同一位置。把悬浮窗拖到另一块屏幕后再截图，会跟随到新屏幕并提示重新框选。手动指定的来源保持到停止共享或再次指定。';
  guide.querySelectorAll('h3')[4].nextElementSibling.textContent = '点「独立置顶」保留当前裁剪和标注，点最近截图中的图钉置顶原图。每次置顶新开一个窗口，最多 10 张。拖动标题栏移动，拖动边缘缩放。双击按原始尺寸查看，拖动查看细节，按 Esc 恢复，再按一次关闭。移入图片可复制或保存。左上角「桌面贴图」可定位、关闭单张或隐藏、显示全部。关闭截图悬浮窗或删除记录不会关闭贴图。';
  guide.querySelectorAll('h3')[2].nextElementSibling.textContent = '点「框选截图」，在当前桌面的定格画面上拖动框选，松开鼠标截图，按 Esc 取消。选择应用窗口或系统无法定位显示器时，在预览内框选。只有选区进入历史记录。';
}
decorate(document);
drawLandscape($('art'));
const editor = createEditor(update);
const history = setupHistory({
  load(image) {
    editor.load(image);
    $('stage').scrollIntoView({ block: 'center' });
    notice('已载入原图。');
  },
  copy, save, pin, notice,
});

function receive(image) {
  if (desktop?.windows) document.querySelector('.screen-access').hidden = true;
  history.closeGallery();
  editor.load(image);
  history.add(image);
  notice('截图已就绪。');
}

const session = new CaptureSession(update, receive, async error => {
  if (checkScreenAccess) {
    const {state, issue} = await checkScreenAccess();
    if (issue === 'cancel') return notice('已取消选取。');
    if (windowsFeedback) {
      if (issue) return windowsFeedback(issue);
      if (error.name === 'NotAllowedError') return windowsFeedback('denied');
      if (error.name === 'NotFoundError') return windowsFeedback('no-display');
      if (error.name !== 'AbortError') return windowsFeedback('unreadable');
    }
    if (desktop.mac && state !== 'granted') return notice('当前版本未获录屏权限。请到工作台查看授权步骤。');
    if (issue === 'no-display') return notice('无法匹配当前屏幕，请点「指定来源」选择显示器。');
    if (issue === 'unavailable') return notice('系统未能提供屏幕列表，请重试或重新启动 FloatShot。');
  }
  const messages = {
    NotAllowedError: desktop ? '未能截取画面。可点「指定来源」重试。' + (desktop.mac ? '请检查「录屏权限」。' : '') : '已取消或未获共享权限。请检查浏览器和系统权限。',
    InvalidStateError: '请回到主页面点击「直接截图」，再使用连续模式。',
    NotReadableError: '系统无法读取此画面，请检查录屏权限或改选窗口。',
    NotFoundError: '没有可用的共享画面。',
    AbortError: '共享已取消。',
    TypeError: '当前窗口无法发起共享，请回到主页面直接截图。',
  };
  notice(messages[error.name] || error.message || '截图失败，请重试。');
});

function notice(text) {
  clearTimeout(noticeTimer);
  message = text;
  update();
  noticeTimer = setTimeout(() => { message = ''; update(); }, 6500);
}

function update() {
  const live = !!session.stream;
  const busy = session.busy;
  const continuous = mode() === 'continuous';
  const region = session.region;
  if (desktop) {
    $('mode-hint').textContent = continuous
      ? '可重复截取同一选区，完成后手动停止共享。'
      : '默认截取鼠标所在屏幕，截完自动停止。';
  }
  const label = busy ? (session.picker ? '框选中…' : '请稍候…') : region ? '截取选区' : live ? '再次截图' : '直接截图';
  const surface = session.stream?.getVideoTracks()[0]?.getSettings().displaySurface;
  const sourceName = { monitor: '屏幕', window: '窗口', browser: '标签页' }[surface] || '画面';
  const scoped = live && continuous;
  function controls(crop, swap, clear) {
    crop.disabled = !canCapture || busy;
    crop.querySelector('span').textContent = crop === $('region')
      ? (region ? '重新框选' : '框选截图') : (region ? '重选' : '框选');
    swap.hidden = !desktop && !scoped;
    if (desktop) {
      swap.textContent = '指定来源';
      swap.title = '选择其他屏幕或窗口并截图';
    }
    clear.hidden = !scoped || !region;
    swap.disabled = clear.disabled = busy;
  }
  controls($('region'), $('switch'), $('whole'));
  $('capture').disabled = !canCapture || busy;
  $('capture').querySelector('span').textContent = label;
  $('pip').disabled = !floating && (!canFloat || !canCapture || busy);
  $('pip').querySelector('span').textContent = floating ? '关闭桌面悬浮窗' : '开启桌面悬浮窗';
  $('stop').hidden = !live;
  document.querySelectorAll('[name="mode"]').forEach(input => { input.disabled = busy; });
  const sharing = scoped ? '共享' + sourceName + (region ? ' · 选区 ' + region.width + ' × ' + region.height : '') : '';
  $('status').textContent = [sharing, message].filter(Boolean).join(' · ');
  if (!floating || floating.closed) return;
  controls(mini('mini-region'), mini('mini-switch'), mini('mini-whole'));
  mini('snap').querySelector('span').textContent = busy ? '请稍候…' : region ? '截选区' : '截图';
  mini('snap').disabled = !canCapture || busy;
  mini('end').hidden = !live;
  mini('result').hidden = !editor.ready || history.browsing;
  const modeStatus = continuous ? '连续截图 · 尚未共享' : '普通截图 · 截完自动停止';
  mini('mini-status').textContent = [sharing, message || history.position].filter(Boolean).join(' · ') || modeStatus;
  if (editor.ready) {
    const thumb = mini('thumb');
    const scale = Math.min(thumb.width / editor.image.width, thumb.height / editor.image.height);
    const w = editor.image.width * scale;
    const h = editor.image.height * scale;
    const ctx = thumb.getContext('2d');
    ctx.clearRect(0, 0, thumb.width, thumb.height);
    ctx.drawImage(editor.image, (thumb.width - w) / 2, (thumb.height - h) / 2, w, h);
  }
}

function shoot(source, select = false, manual = false) {
  message = '';
  session.shoot(source, mode() === 'continuous', select, manual);
}

function switchSource(source) {
  const reselect = !!session.region;
  session.stop();
  shoot(source, reselect, !!desktop);
}

function clearRegion() {
  session.region = null;
  notice('已清除选区，下次截取完整共享画面。');
}

function png() {
  return new Promise((resolve, reject) => {
    editor.image.toBlob(blob => blob ? resolve(blob) : reject(new Error('无法编码图片。')), 'image/png');
  });
}

async function copy(source, blob, feedback = notice) {
  try {
    if (desktop) {
      await desktop.copy(new Uint8Array(await (blob || await png()).arrayBuffer()));
      return feedback('图片已复制。');
    }
    const item = new source.ClipboardItem({ 'image/png': blob || png() });
    await source.navigator.clipboard.write([item]);
    feedback('图片已复制。');
  } catch { feedback('无法写入剪贴板，请保存 PNG。'); }
}

async function save(source, blob, feedback = notice) {
  try {
    if (desktop) {
      const saved = await desktop.save(new Uint8Array(await (blob || await png()).arrayBuffer()));
      if (saved) feedback('图片已保存。');
      return;
    }
    const link = source.document.createElement('a');
    link.download = 'FloatShot-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png';
    link.href = URL.createObjectURL(blob || await png());
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  } catch { feedback('保存失败，请回到主页面重试。'); }
}

function openFloating(forPins) {
  if (floating && !floating.closed) return Promise.resolve(floating);
  if (!opening) {
    const size = forPins ? { width: 580, height: 480 } : { width: 340, height: 178 };
    const popup = () => window.open('about:blank', 'floatshot-panel',
      'popup,width=' + Math.max(size.width, 385) + ',height=' + Math.max(size.height, 205));
    opening = (desktop ? Promise.resolve(popup()) : window.documentPictureInPicture.requestWindow(size))
      .then(prepareFloating)
      .finally(() => { opening = null; });
  }
  return opening;
}

function prepareFloating(win) {
  const doc = win.document;
  doc.title = 'FloatShot';
  doc.documentElement.lang = 'zh-CN';
  const sheet = doc.createElement('link');
  sheet.rel = 'stylesheet';
  sheet.href = new URL('./style.css', location.href).href;
  doc.head.append(sheet);
  doc.body.className = 'mini';
  doc.body.append(doc.importNode($('mini').content, true));
  decorate(doc);
  floating = win;
  const openedAt = Date.now();
  win.addEventListener('pagehide', () => {
    if (floating !== win) return;
    board?.dispose();
    board = null;
    history.detach();
    floating = null;
    session.stop();
    notice(!desktop && Date.now() - openedAt < 1200
      ? '悬浮窗未能保持打开，请在桌面版 Chrome 或 Edge 中打开本页。'
      : '悬浮窗已关闭。');
  }, { once: true });
  if (desktop) mini('board').remove();
  else board = createBoard(win, copy);
  history.attach(win, navigating => {
    if (navigating) message = '';
    update();
  });
  mini('snap').onclick = () => shoot(win);
  mini('mini-region').onclick = () => shoot(win, true);
  mini('mini-switch').onclick = () => switchSource(win);
  mini('mini-whole').onclick = clearRegion;
  mini('end').onclick = stop;
  mini('quick-pin').onclick = () => pin();
  mini('quick-copy').onclick = () => copy(win);
  mini('quick-save').onclick = () => save(win);
  message = '';
  update();
  return win;
}

async function pin(blob, feedback = notice) {
  if (!canFloat) return feedback('此浏览器无法置顶图片，请在桌面版 Chrome 或 Edge 中打开。');
  try {
    if (desktop) return feedback(await desktopPins.add(blob || await png()));
    // Start opening the native window in this click, before any asynchronous PNG encoding.
    const [win, snapshot] = await Promise.all([openFloating(true), blob || png()]);
    if (win.closed || win !== floating) return;
    feedback(board.add(snapshot));
  } catch {
    feedback(desktop ? '无法打开独立贴图，请重试。' : '无法固定到桌面，请检查画中画权限。');
  }
}

$('pin').onclick = () => pin();
$('pip').onclick = async () => {
  if (floating) return floating.close();
  try {
    await openFloating(false);
  } catch {
    notice(desktop ? '悬浮窗打开失败，请重试。' : '当前浏览器无法打开悬浮窗，请直接截图。');
  }
};
function stop() {
  session.stop();
  notice('已停止共享。');
}
$('capture').onclick = () => shoot(window);
$('region').onclick = () => shoot(window, true);
$('switch').onclick = () => switchSource(window);
$('whole').onclick = clearRegion;
$('stop').onclick = stop;
$('copy').onclick = () => copy(window);
$('save').onclick = () => save(window);
$('help').onclick = () => $('guide').showModal();
document.querySelectorAll('[name="mode"]').forEach(input => {
  input.onchange = () => {
    message = '';
    session.stop();
  };
});
window.addEventListener('pagehide', () => session.stop());

async function importImage(file) {
  if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type)) return notice('请选择 PNG、JPEG 或 WebP 图片。');
  try {
    const bitmap = await createImageBitmap(file);
    try {
      if (bitmap.width * bitmap.height > 35000000) return notice('图片过大，请选择小于 3500 万像素的图片。');
      editor.load(bitmap);
      history.add(editor.image);
      notice('图片已导入。');
    } finally { bitmap.close(); }
  } catch { notice('无法读取图片，请换一张重试。'); }
}
$('import').onclick = () => $('file').click();
$('file').onchange = event => {
  importImage(event.target.files[0]);
  event.target.value = '';
};
window.addEventListener('paste', event => {
  if (event.clipboardData.files.length) importImage(event.clipboardData.files[0]);
});
window.addEventListener('dragover', event => event.preventDefault());
window.addEventListener('drop', event => {
  event.preventDefault();
  importImage(event.dataTransfer.files[0]);
});
if (!canCapture) $('tip').textContent = '此环境无法发起屏幕共享。请用桌面浏览器打开 HTTPS 页面，或导入图片。';
else if (!canFloat) $('tip').textContent = '此浏览器未提供桌面悬浮窗。可直接截图，或改用支持画中画的桌面版 Chrome 或 Edge。';
update();
