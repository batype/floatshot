// Use an isolated profile. Only the Windows CI runner captures its desktop and writes the system clipboard.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const load = require('node:module').createRequire(path.join(__dirname, '../desktop/package.json'));
const { _electron: electron } = load('playwright');

async function test() {
  const deadline = setTimeout(() => { console.error('Desktop test timed out'); process.exit(1); }, 75000);
  deadline.unref();
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'floatshot-tests-'));
  const root = path.join(__dirname, '../desktop');
  const packed = process.env.FLOATSHOT_PACKAGED;
  const mac = process.platform === 'darwin';
  const binary = mac ? 'dist/mac-arm64/FloatShot.app/Contents/MacOS/FloatShot' : 'dist/win-unpacked/FloatShot.exe';
  const app = await electron.launch({
    executablePath: packed ? path.join(root, binary) : load('electron'),
    args: ['--user-data-dir=' + temp, ...(packed ? [] : [root])], timeout: 30000,
  });
  app.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()); });
  async function previewOf(win, name) {
    if (process.env.FLOATSHOT_PREVIEW) {
      await win.screenshot({path:path.join(process.env.FLOATSHOT_PREVIEW, 'shot-' + name + '.png')});
    }
  }
  function trace(page) {
    page.setDefaultTimeout(15000);
    page.on('console', msg => { if (msg.type() === 'warning') console.warn(msg.text().slice(0,200)); });
    page.on('pageerror', e => console.error(e.message));
    page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()); });
  }
  async function dismiss(win) {
    // The keydown handler destroys the native target before Playwright sends keyup.
    const closed = win.waitForEvent('close');
    await win.keyboard.down('Escape').catch(error => { if (!win.isClosed()) throw error; });
    await closed;
  }
  try {
    const page = await app.firstWindow();
    trace(page);
    app.on('window', trace);
    await page.locator('#capture:enabled').waitFor();
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
    assert.match(await page.title(), mac ? /Mac/ : /Windows/);
    if (!process.env.GITHUB_ACTIONS || mac) {
      await app.evaluate(({ clipboard }) => {
        let items = [];
        clipboard.write = async data => { items = data; };
        clipboard.read = async () => items;
      });
    }
    const savePath = path.join(temp, 'test.png');
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({canceled:false, filePath});
    }, savePath);
    await previewOf(page, 'empty');
    await page.check('#remember');
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 400;
      canvas.height = 200;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#098268';
      ctx.fillRect(0,0,400,200);
      const file = await new Promise(done => canvas.toBlob(done));
      const dt = new DataTransfer();
      dt.items.add(new File([file], 'green.png', {type:'image/png'}));
      window.dispatchEvent(new DragEvent('drop', {dataTransfer:dt}));
    });
    await page.locator('#history img').first().waitFor();
    await previewOf(page, 'workspace');
    await page.click('#copy');
    await page.locator('#status').filter({hasText:'已复制'}).waitFor();
    assert.deepEqual(await app.evaluate(async ({clipboard,nativeImage}) => {
      const [item] = await clipboard.read();
      const png = await item.getType('image/png');
      return nativeImage.createFromBuffer(Buffer.from(await png.arrayBuffer())).getSize();
    }), {width:400,height:200});
    await page.click('#save');
    await page.locator('#status').filter({hasText:'已保存'}).waitFor();
    assert.equal((await fs.readFile(savePath)).readUInt32BE(16),400);
    const canvas = page.locator('#canvas');
    const area = await canvas.boundingBox();
    await page.mouse.move(area.x + 15,area.y + 15);
    await page.mouse.down();
    await page.mouse.move(area.x + 120, area.y + 80,{steps:3});
    await page.mouse.up();
    assert.equal(await canvas.evaluate(c=>c.width),105);
    await page.click('#undo');
    assert.equal(await canvas.evaluate(c=>c.width),400);
    await page.reload();
    await page.locator('#history img').first().waitFor();
    console.log('Import, crop, undo, clipboard, native save and persistent history passed');
    const next = () => app.waitForEvent('window', {timeout:20000});
    async function pinFrom(source, selector, width) {
      const opened = next();
      await source.click(selector);
      const win = await opened;
      const photo = win.locator('.pin-frame img');
      await photo.waitFor();
      assert.equal(await photo.evaluate(async i => { await i.decode(); return i.naturalWidth; }), width);
      assert.equal(await win.locator('img').count(), 1);
      assert(await (await app.browserWindow(win)).evaluate(w => w.isAlwaysOnTop()));
      return win;
    }

    const firstPin = await pinFrom(page, '.pin-record', 400);
    assert.equal(app.windows().length, 2);
    await page.click('.view');
    const viewed = await pinFrom(page, '#pin-record', 400);
    await dismiss(viewed);
    await page.click('#edit-record');
    await canvas.waitFor();
    const rect = await canvas.boundingBox();
    await page.mouse.move(rect.x + 10, rect.y + 10);
    await page.mouse.down();
    await page.mouse.move(rect.x + 270, rect.y + 160, { steps: 4 });
    await page.mouse.up();
    const secondPin = await pinFrom(page, '#pin', 260);
    await page.click('#undo');
    assert.equal(await canvas.evaluate(c => c.width), 400);
    const firstWindow = await app.browserWindow(firstPin);
    const secondWindow = await app.browserWindow(secondPin);
    assert.notEqual(await firstWindow.evaluate(w => w.id), await secondWindow.evaluate(w => w.id));
    const boundsBefore = await secondWindow.evaluate(w => w.getBounds());
    assert.notDeepEqual(await firstWindow.evaluate(w => w.getPosition()), [boundsBefore.x, boundsBefore.y]);
    await firstWindow.evaluate(w => { w.setPosition(100, 120); w.setContentSize(280, 155); });
    assert.deepEqual(await secondWindow.evaluate(w => w.getBounds()), boundsBefore);
    await firstPin.locator('.pin-frame img').dblclick();
    await firstPin.locator('.actual').waitFor();
    assert.equal(await secondPin.locator('.actual').count(), 0);
    await firstPin.keyboard.press('Escape');
    await firstPin.locator('.actual').waitFor({state:'detached'});
    await secondPin.hover('.pin-frame');
    await previewOf(secondPin, 'pin');
    await secondPin.click('.copy-pin');
    await secondPin.locator('[role=status]').filter({hasText:'已复制'}).waitFor();
    await secondPin.click('.save-pin');
    await secondPin.locator('[role=status]').filter({hasText:'已保存'}).waitFor();
    assert.equal((await fs.readFile(savePath)).readUInt32BE(16), 260);
    assert.equal(await page.innerText('#pin-total'), '2');
    await page.click('#pin-manager');
    if (process.env.FLOATSHOT_PREVIEW) {
      await previewOf(page, 'menu');
      const mainWindow = await app.browserWindow(page);
      await mainWindow.evaluate(w => w.setSize(780, 600));
      await page.waitForFunction(() => innerWidth <= 780);
      await previewOf(page, 'narrow');
      await mainWindow.evaluate(w => w.setSize(1180, 830));
    }
    await page.click('#pin-visibility');
    await page.locator('#pin-visibility').filter({hasText:'全部显示'}).waitFor();
    assert(!await firstWindow.evaluate(w => w.isVisible()));
    assert(!await secondWindow.evaluate(w => w.isVisible()));
    await page.click('#pin-visibility');
    await page.locator('.locate').last().click();
    assert(await firstWindow.evaluate(w => w.isVisible()));
    assert(await secondWindow.evaluate(w => w.isVisible()));
    await dismiss(firstPin);
    await page.locator('#pin-total').filter({hasText:'1'}).waitFor();
    const openPanel = async () => {
      const opened = next();
      await page.click('#pip');
      const panel = await opened;
      await panel.locator('#snap').waitFor();
      assert.equal(await panel.locator('#board').count(), 0);
      assert(await (await app.browserWindow(panel)).evaluate(w => w.isAlwaysOnTop()));
      return panel;
    };
    const mini = await openPanel();
    await previewOf(mini, 'mini');
    await mini.click('#records');
    const fromGallery = await pinFrom(mini, '#mini-pin', 400);
    await dismiss(fromGallery);
    await mini.click('#records');
    const thirdPin = await pinFrom(mini, '#quick-pin', 400);
    await mini.close();
    await page.locator('#pip').filter({hasText:'开启'}).waitFor();
    assert(!thirdPin.isClosed() && !secondPin.isClosed());
    await page.click('#pin-manager');
    const closed = thirdPin.waitForEvent('close');
    await page.locator('.pin-entry .remove').first().click();
    await closed;
    await page.keyboard.press('Escape');
    await page.locator('#pin-total').filter({hasText:'1'}).waitFor();
    assert.equal(await page.locator('#history img').count(), 1);
    const panel = await openPanel();
    console.log('Independent pin windows, placement, edited snapshot, zoom, clipboard, save, hide/show, locate, panel close and single removal passed');
    if (mac) {
      await page.getByRole('button',{name:'录屏权限'}).waitFor();
      // Exercise the real media request and cancellation without reading any Mac pixels.
      await app.evaluate(({desktopCapturer,systemPreferences}) => {
        // Denied access must remain visible even after the failure toast expires.
        const read = systemPreferences.getMediaAccessStatus;
        systemPreferences.getMediaAccessStatus = () => 'denied';
        globalThis.restorePermissionReader = () => { systemPreferences.getMediaAccessStatus = read; };
        desktopCapturer.getSources = async options => {
          globalThis.sourceTypes = options.types;
          globalThis.previewSize = options.thumbnailSize.width;
          return [];
        };
      });
      await page.click('#capture');
      await page.locator('#capture:enabled').waitFor();
      assert.deepEqual(await app.evaluate(()=>globalThis.sourceTypes),['screen']);
      assert.equal(await app.evaluate(()=>globalThis.previewSize),2);
      await page.locator('.screen-access').waitFor();
      await page.locator('#status').filter({hasText:'未获录屏权限'}).waitFor();
      assert.equal(await page.locator('#history img').count(),1);
      assert.equal(await page.locator('.screen-access button').count(),3);
      await app.evaluate(()=>globalThis.restorePermissionReader());
      await page.getByText('重新检测', {exact:true}).click();
      const realStatus = await app.evaluate(({systemPreferences})=>systemPreferences.getMediaAccessStatus('screen'));
      assert.equal(await page.locator('.screen-access').isVisible(),realStatus !== 'granted');
      console.log('Permission denial, persistent recovery UI, state recheck and unchanged history passed');
      const selecting = next();
      await page.click('#switch');
      const picker = await selecting;
      await picker.locator('#loading').filter({hasNotText:'正在读取'}).waitFor();
      await picker.click('#cancel');
      await page.locator('#capture:enabled').waitFor();
      assert.deepEqual(await app.evaluate(()=>globalThis.sourceTypes),['screen','window']);
      console.log('Automatic display-only path and explicit picker cancellation passed');
      await page.check('[value=continuous]');
      await page.evaluate(() => {
        // Generate an isolated test source. No macOS screen recording is requested.
        navigator.mediaDevices.getDisplayMedia = async () => {
          const sample = document.createElement('canvas');
          sample.width = 640;
          sample.height = 480;
          const ctx = sample.getContext('2d');
          const update = () => {
            ctx.fillStyle = '#209870';
            ctx.fillRect(0,0,640,480);
          };
          update();
          const stream = sample.captureStream(10);
          const repaint = setInterval(() => {
            if (!stream.active) clearInterval(repaint);
            else update();
          },100);
          return stream;
        };
      });
      const covering = next();
      await page.click('#region');
      const overlay = await covering;
      const preview = overlay.locator('.region-frame canvas');
      await preview.waitFor();
      const display = await app.evaluate(({screen})=>screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds);
      await overlay.waitForFunction(({width,height})=>innerWidth===width && innerHeight===height, display);
      const overlayBounds = await preview.boundingBox();
      console.log('Current monitor and overlay',display,overlayBounds);
      await overlay.mouse.move(overlayBounds.width*.25,overlayBounds.height*.25);
      await overlay.mouse.down();
      await overlay.mouse.move(overlayBounds.width*.75,overlayBounds.height*.75,{steps:4});
      await overlay.mouse.up();
      await page.locator('#whole').waitFor();
      await page.click('#capture');
      await page.locator('#history img').nth(2).waitFor();
      assert.deepEqual(await canvas.evaluate(c=>[c.width,c.height]),[320,240]);
      await page.click('#stop');
      assert(await secondWindow.evaluate(w => w.isVisible()));
      console.log('macOS synthetic stream, selection and continuous repeat passed');
      return;
    }
    if (!process.env.GITHUB_ACTIONS || process.platform !== 'win32') return;
    const probe = page.getByRole('button', {name:'检测屏幕',exact:true});
    await probe.click();
    await page.locator('#status').filter({hasText:'当前屏幕缩放'}).waitFor();
    assert.equal(await page.locator('#history img').count(),1);
    await app.evaluate(({desktopCapturer}) => {
      const original = desktopCapturer.getSources;
      globalThis.restoreSources = () => { desktopCapturer.getSources = original; };
      desktopCapturer.getSources = async () => [];
    });
    await page.click('#capture');
    await page.locator('.screen-access').filter({hasText:'找不到当前显示器'}).waitFor();
    await app.evaluate(({desktopCapturer}) => {
      desktopCapturer.getSources = async () => { throw new Error('Unavailable desktop'); };
    });
    await page.click('#region');
    await page.locator('.screen-access').filter({hasText:'未能提供截图来源'}).waitFor();
    await app.evaluate(()=>globalThis.restoreSources());
    await page.getByRole('button',{name:'重新检测'}).click();
    await page.locator('.screen-access').waitFor({state:'hidden'});
    assert.equal(await page.locator('#history img').count(),1);
    console.log('Windows display detection, missing and unavailable source recovery passed');
    await page.check('[value=continuous]');
    const main = await app.browserWindow(page);
    await main.evaluate(w => w.minimize());
    await panel.bringToFront();
    const covering = next();
    await panel.click('#mini-region');
    const overlay = await covering;
    const preview = overlay.locator('.region-frame canvas');
    await preview.waitFor();
    const display = await app.evaluate(({screen})=>screen.getPrimaryDisplay().bounds);
    const windowInfo = await app.browserWindow(overlay);
    console.log('Native overlay',await windowInfo.evaluate(w=>[w.isFullScreen(),w.getBounds()]));
    await overlay.waitForFunction(({width,height})=>innerWidth===width && innerHeight===height,display);
    const bounds = await preview.boundingBox();
    console.log('Monitor and overlay dimensions', display, bounds);
    assert.ok(Math.abs(display.width-bounds.width)<3 && Math.abs(display.height-bounds.height)<3);
    await overlay.mouse.move(35,90);
    await overlay.mouse.down();
    await overlay.mouse.move(235,210,{steps:5});
    await overlay.mouse.up();
    await panel.locator('#mini-whole').waitFor();
    console.log('Region selected');
    assert(await main.evaluate(w => w.isMinimized()));
    await page.locator('#history img').nth(1).waitFor({state:'attached'});
    const shot = await canvas.evaluate(c=>[c.width,c.height]);
    assert.ok(shot[0]>100 && shot[0]<400 && shot[1]>60 && shot[1]<240);
    await panel.click('#snap');
    await page.locator('#history img').nth(2).waitFor({state:'attached'});
    assert.deepEqual(await canvas.evaluate(c=>[c.width,c.height]), shot);
    const again = next();
    await panel.click('#mini-region');
    const second = await again;
    await second.locator('.region-frame canvas').waitFor();
    await second.waitForFunction(()=>document.hasFocus());
    console.log('Dismissing repeated region');
    await dismiss(second);
    await panel.locator('#snap:enabled').waitFor();
    await panel.click('#end');
    await panel.click('#back');
    await page.waitForFunction(()=>document.visibilityState==='visible');
    assert.equal(await page.locator('#history img').count(),3);
    console.log('Repeat and cancel completed');
    await page.check('[value=single]');
    await page.click('#capture');
    await page.locator('#history img').nth(3).waitFor();
    assert.deepEqual(await canvas.evaluate(c => [c.width,c.height]), [display.width,display.height]);
    console.log('Direct full screen completed');
    const choose = next();
    await page.click('#switch');
    const picker = await choose;
    await picker.locator('#monitors button').first().waitFor();
    console.log('Manual picker opened');
    await picker.click('#cancel');
    await page.locator('#capture:enabled').waitFor();
    await page.locator('#status').filter({hasText:'已取消选取'}).waitFor();
    assert.equal(await page.locator('.screen-access').isVisible(),false);
    assert.equal(await page.locator('#history img').count(),4);
    await page.click('#capture');
    await page.locator('#history img').nth(4).waitFor();
    const actual = await canvas.evaluate(c => [c.width,c.height]);
    assert.deepEqual(actual, [display.width,display.height]);
    console.log('Direct current screen, native region, repeat, cancel, minimized capture and optional source picker passed');
  } catch(error) {
    for (const win of app.windows()) {
      console.error(await win.evaluate(()=>[document.title,document.querySelector('#status,#mini-status,#loading')?.textContent]).catch(()=>null));
    }
    throw error;
  } finally { await app.close(); }
}
test().catch(e=>{ console.error(e);process.exitCode=1; });
