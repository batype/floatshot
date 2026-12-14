// Headed Chromium in an isolated virtual display, sharing only the fixture tab.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { extname } = require('node:path');

const server = createServer(async (req, res) => {
  if (req.url === '/fixture') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end('<title>FloatShot Fixture</title><body style="background:rgb(35,100,200)">TEST</body>');
  }
  const name = req.url === '/' ? 'index.html' : req.url.slice(1);
  if (!/^[a-z]+\.(js|html|css)$/.test(name)) return res.writeHead(404).end();
  const type = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
  try {
    const bytes = await readFile('site/' + name);
    res.writeHead(200, { 'Content-Type': type[extname(name)] + '; charset=utf-8' });
    res.end(bytes);
  } catch { res.writeHead(404).end(); }
});

async function test() {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    args: ['--auto-select-tab-capture-source-by-title=FloatShot Fixture'],
  });
  try {
    const context = await browser.newContext({ viewport: null, acceptDownloads: true });
    const source = await context.newPage();
    await source.goto(host + '/fixture');
    const main = await context.newPage();
    main.on('pageerror', error => console.error(error.message));
    await main.goto(host);
    main.setDefaultTimeout(12000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: host });
    const clipboardPixel = page => page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      const bitmap = await createImageBitmap(await item.getType('image/png'));
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, bitmap.width >> 1, bitmap.height >> 1, 1, 1, 0, 0, 1, 1);
      bitmap.close();
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    });
    await main.check('#remember');
    await main.click('#pip');
    await main.waitForFunction(() => window.documentPictureInPicture?.window?.document.querySelector('#snap'));
    console.log('Native Document PiP opened');
    const floating = await findPip(context, main, source);
    floating.setDefaultTimeout(12000);
    const client = await context.newCDPSession(main);
    const {windowId} = await client.send('Browser.getWindowForTarget');
    await client.send('Browser.setWindowBounds', {windowId, bounds: {windowState: 'minimized'}});
    // PiP can keep the opener's document visible to Chrome while its window is minimized.
    for (let attempt = 0; attempt < 30; attempt++) {
      const current = await client.send('Browser.getWindowBounds', {windowId});
      if (current.bounds.windowState === 'minimized') break;
      await delay(100);
    }
    await floating.bringToFront();
    const state = await client.send('Browser.getWindowBounds', {windowId});
    assert.equal(state.bounds.windowState, 'minimized');
    console.log('Main window confirmed minimized at shutter click');
    await floating.click('#snap');
    try {
      await floating.locator('#result').waitFor({state:'visible'});
    } catch (error) {
      console.error(await floating.locator('#mini-status').textContent());
      throw error;
    }
    const pixel = () => main.evaluate(() => {
      const canvas = document.querySelector('#canvas');
      return Array.from(canvas.getContext('2d').getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data);
    });
    const after = await client.send('Browser.getWindowBounds', {windowId});
    console.log('Main window state after capture:', after.bounds.windowState);
    const color = await pixel();
    console.log('Captured fixture from PiP', color);
    assert.ok(Math.abs(color[2]-200) < 10 && Math.abs(color[0]-35) < 10);
    assert.equal(await floating.locator('#end').isVisible(), false);
    await client.send('Browser.setWindowBounds', {windowId, bounds: {windowState: 'normal'}});
    await main.bringToFront();
    await main.check('[value=continuous]');
    await main.click('#capture');
    await main.waitForFunction(() => !document.querySelector('#stop').hidden && !document.querySelector('#capture').disabled);
    await source.evaluate(() => document.body.style.background = 'rgb(215,100,30)');
    await client.send('Browser.setWindowBounds', {windowId, bounds: {windowState: 'minimized'}});
    await floating.bringToFront();
    for (let attempt = 0; attempt < 30; attempt++) {
      if ((await client.send('Browser.getWindowBounds', {windowId})).bounds.windowState === 'minimized') break;
      await delay(100);
    }
    assert.equal((await client.send('Browser.getWindowBounds', {windowId})).bounds.windowState, 'minimized');
    await floating.click('#snap');
    await floating.waitForFunction(() => {
      const canvas = document.querySelector('#thumb');
      return canvas.getContext('2d').getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data[0] > 195;
    });
    const repeated = await client.send('Browser.getWindowBounds', {windowId});
    console.log('Main window after continuous shot:', repeated.bounds.windowState);
    assert.equal(repeated.bounds.windowState, 'minimized');
    await floating.click('#end');
    await main.locator('#history img').nth(2).waitFor({state: 'attached'});
    await floating.click('#records');
    await floating.click('#mini-next');
    await floating.click('#mini-copy');
    await floating.locator('#mini-status').filter({hasText:'图片已复制。'}).waitFor();
    assert.ok((await clipboardPixel(floating))[2] > 180);
    await floating.click('#mini-pin');
    const tiles = floating.locator('.tile');
    await tiles.first().waitFor();
    await floating.click('#records');
    await floating.click('#quick-pin');
    await tiles.nth(1).waitFor();
    await floating.waitForFunction(() => [...document.querySelectorAll('.tile img')].every(img => img.naturalWidth > 0));
    await floating.click('#toggle-tools');
    assert.equal(await floating.locator('#snap').isVisible(), false);
    assert.equal(await tiles.first().isVisible(), true);
    assert.equal((await client.send('Browser.getWindowBounds', {windowId})).bounds.windowState, 'minimized');
    await tiles.first().locator('.expand').click();
    assert.equal(await tiles.nth(1).isVisible(), false);
    await floating.keyboard.press('Escape');
    await tiles.nth(1).locator('.expand').hover();
    await tiles.nth(1).locator('.copy-pin').click();
    await floating.locator('#pin-status').filter({hasText:'图片已复制。'}).waitFor();
    assert.ok((await clipboardPixel(floating))[0] > 195);
    await tiles.first().locator('.expand').hover();
    await tiles.first().locator('.unpin').click();
    assert.equal(await tiles.count(), 1);
    await floating.click('#toggle-tools');
    console.log('Two pinned images while minimized, zoom, clipboard and individual removal passed');
    assert.ok((await pixel())[0] > 195);
    console.log('PiP selected and copied an older screenshot without replacing the canvas');
    assert.equal(await main.locator('#stop').isVisible(), false);
    console.log('Continuous mode updated pixels, stop synchronized');
    await client.send('Browser.setWindowBounds', {windowId, bounds: {windowState: 'normal'}});
    await main.bringToFront();
    const bounds = await main.locator('#canvas').boundingBox();
    const before = await main.locator('#size').textContent();
    await main.mouse.move(bounds.x+10, bounds.y+10);
    await main.mouse.down();
    await main.mouse.move(bounds.x+bounds.width/2, bounds.y+bounds.height/2, {steps:4});
    await main.mouse.up();
    assert.notEqual(await main.locator('#size').textContent(), before);
    await main.click('#pin');
    await tiles.nth(1).waitFor();
    const pinnedWidth = await tiles.nth(1).locator('img').evaluate(async img => {
      await img.decode();
      return img.naturalWidth;
    });
    assert.equal(pinnedWidth, await main.locator('#canvas').evaluate(canvas => canvas.width));
    await main.click('#undo');
    assert.ok(pinnedWidth < await main.locator('#canvas').evaluate(canvas => canvas.width));
    assert.equal(await main.locator('#size').textContent(), before);
    const download = main.waitForEvent('download');
    await main.click('#save');
    assert.match((await download).suggestedFilename(), /\.png$/);
    console.log('Crop, undo and download passed');
    await main.click('#copy');
    await main.getByText('图片已复制。', {exact: true}).waitFor();
    await main.locator('#history img').nth(2).waitFor();
    const records = main.locator('#history .record');
    await records.nth(1).locator('.duplicate').click();
    await main.locator('#history-status').filter({hasText:'图片已复制。'}).waitFor();
    assert.ok((await clipboardPixel(main))[2] > 180);
    assert.ok((await pixel())[0] > 195);
    await records.first().locator('.view').click();
    await main.keyboard.press('ArrowRight');
    assert.equal(await main.locator('#position').innerText(), '2 / 3');
    await main.click('#copy-record');
    await main.locator('#viewer-status').filter({hasText:'图片已复制。'}).waitFor();
    assert.ok((await clipboardPixel(main))[2] > 180);
    const fromHistory = main.waitForEvent('download');
    await main.click('#save-record');
    assert.match((await fromHistory).suggestedFilename(), /\.png$/);
    await main.keyboard.press('Escape');
    assert.ok((await pixel())[0] > 195);
    await main.reload();
    await records.nth(2).waitFor();
    await records.first().locator('.pin-record').click();
    await main.waitForFunction(() => window.documentPictureInPicture?.window?.document.querySelectorAll('.tile').length === 1);
    await records.nth(1).locator('.view').click();
    await main.click('#pin-record');
    await main.waitForFunction(() => window.documentPictureInPicture.window.document.querySelectorAll('.tile').length === 2);
    console.log('History can open a new PiP board and add multiple originals');
    await main.click('#edit-record');
    await main.locator('#canvas').waitFor();
    assert.ok((await pixel())[2] > 180);
    main.once('dialog', dialog => dialog.accept());
    await records.first().locator('.remove').click();
    await records.nth(2).waitFor({state: 'detached'});
    await main.reload();
    await records.nth(1).waitFor();
    assert.equal(await records.count(), 2);
    await main.uncheck('#remember');
    await main.click('#capture');
    await records.nth(2).waitFor();
    assert.equal(await records.first().locator('.metadata span').innerText(), '临时');
    await main.reload();
    await records.nth(1).waitFor();
    assert.equal(await records.count(), 2);
    main.once('dialog', dialog => dialog.accept());
    await main.click('#clear');
    await records.first().waitFor({ state: 'detached' });
    console.log('History preview, clipboard pixels, export, edit, persistence, session expiry and deletion passed');
    // Capture a small rectangle from the right quarter. A full-frame fallback would be blue.
    await source.evaluate(() => {
      document.body.style.background = 'linear-gradient(to right, rgb(35,100,200) 75%, rgb(215,100,30) 75%) fixed';
    });
    await main.bringToFront();
    async function selectRight(page) {
      const canvas = page.locator('.region-frame canvas');
      await canvas.waitFor();
      const [width, height] = await canvas.evaluate(c => [c.width, c.height]);
      const box = await canvas.boundingBox();
      await page.mouse.move(box.x + box.width * .96, box.y + box.height * .8);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * .80, box.y + box.height * .2, {steps:5});
      await page.locator('.selection').waitFor();
      await page.mouse.up();
      await canvas.waitFor({state:'detached'});
      const result = await main.locator('#canvas').evaluate(c => [c.width, c.height]);
      assert.ok(Math.abs(result[0] / width - .16) < .025);
      assert.ok(Math.abs(result[1] / height - .6) < .025);
      assert.ok((await pixel())[0] > 195);
      return result;
    }
    await main.check('[value=single]');
    await main.click('#region');
    await main.locator('.region-picker').waitFor();
    assert.equal(await main.locator('#stop').isVisible(), false);
    await main.keyboard.press('Escape');
    await main.locator('.region-picker').waitFor({state:'detached'});
    assert.equal(await records.count(), 0);
    await main.check('#remember');
    await main.click('#region');
    const selected = await selectRight(main);
    await records.first().waitFor();
    await main.reload();
    const stored = records.first().locator('img');
    await stored.waitFor();
    assert.deepEqual(await stored.evaluate(async img => {
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }), selected);
    assert.equal(await records.count(), 1);
    console.log('Single region, Escape cancellation and cropped-only IndexedDB history passed');

    await main.check('[value=continuous]');
    await main.click('#pip');
    await main.waitForFunction(() => window.documentPictureInPicture?.window?.document.querySelector('#snap'));
    const mini = await findPip(context, main, source);
    mini.setDefaultTimeout(12000);
    await client.send('Browser.setWindowBounds', {windowId, bounds: {windowState: 'minimized'}});
    await mini.bringToFront();
    await mini.click('#mini-region');
    const originalSize = await selectRight(mini);
    await records.nth(1).waitFor({state:'attached'});
    assert.equal(await mini.locator('#mini-whole').isVisible(), true);
    assert.equal((await client.send('Browser.getWindowBounds', {windowId})).bounds.windowState, 'minimized');
    await source.evaluate(() => {
      document.body.style.background = 'linear-gradient(to right, rgb(35,100,200) 75%, rgb(30,225,60) 75%) fixed';
    });
    await mini.click('#snap');
    await records.nth(2).waitFor({state:'attached'});
    assert.ok((await pixel())[1] > 195);
    assert.deepEqual(await main.locator('#canvas').evaluate(c => [c.width,c.height]), originalSize);
    await mini.click('#mini-region');
    await mini.click('.region-cancel');
    assert.equal(await mini.locator('#mini-whole').isVisible(), true);
    await mini.click('#mini-switch');
    await mini.locator('.region-picker').waitFor();
    assert.equal(await records.count(), 3);
    await mini.click('.region-stop');
    assert.equal(await mini.locator('#end').isVisible(), false);
    assert.equal(await mini.locator('#mini-whole').isVisible(), false);
    assert.equal(await records.count(), 3);
    console.log('Minimized PiP region, new pixels in same region, reselection, source change and stop passed');
  } finally { await browser.close(); }
}

async function findPip(context, main, source) {
  for (const page of context.pages()) {
    if (page !== main && page !== source && await page.locator('#snap').count()) return page;
  }
  throw new Error('PiP target unavailable: ' + context.pages().map(page => page.url()).join(', '));
}

test().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
