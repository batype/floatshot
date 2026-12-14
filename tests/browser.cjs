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
    await main.click('#undo');
    assert.equal(await main.locator('#size').textContent(), before);
    const download = main.waitForEvent('download');
    await main.click('#save');
    assert.match((await download).suggestedFilename(), /\.png$/);
    console.log('Crop, undo and download passed');
    await main.click('#copy');
    await main.getByText('图片已复制。', {exact: true}).waitFor();
    await main.locator('#history img').nth(2).waitFor();
    await main.reload();
    await main.locator('#history img').nth(2).waitFor();
    await main.locator('#history button').first().click();
    await main.locator('#canvas').waitFor();
    main.once('dialog', dialog => dialog.accept());
    await main.click('#clear');
    await main.locator('#history img').first().waitFor({ state: 'detached' });
    console.log('Clipboard and IndexedDB saved, restored and cleared');
  } finally { await browser.close(); }
}

async function findPip(context, main, source) {
  for (const page of context.pages()) {
    if (page !== main && page !== source && await page.locator('#snap').count()) return page;
  }
  throw new Error('PiP target unavailable: ' + context.pages().map(page => page.url()).join(', '));
}

test().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
