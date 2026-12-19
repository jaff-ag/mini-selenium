// Mini Selenium: drives Chrome through the DevTools Protocol. No dependencies, Node 22+.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const By = {
  css: (value) => ({ type: 'css', value }),
  id: (value) => ({ type: 'css', value: `[id=${JSON.stringify(value)}]` }),
  name: (value) => ({ type: 'css', value: `[name=${JSON.stringify(value)}]` }),
  xpath: (value) => ({ type: 'xpath', value }),
};

const KEYS = {
  Enter: { keyCode: 13, text: '\r' },
  Tab: { keyCode: 9 },
  Escape: { keyCode: 27 },
  Backspace: { keyCode: 8 },
};

function findChrome() {
  const list = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
      .filter(Boolean).map((p) => path.join(p, 'Google/Chrome/Application/chrome.exe')),
  ];
  const found = list.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error('Chrome not found. Set CHROME_PATH to your Chrome executable.');
  return found;
}

function findEdge() {
  const list = [
    process.env.EDGE_PATH,
    '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
      .filter(Boolean).map((p) => path.join(p, 'Microsoft/Edge/Application/msedge.exe')),
  ];
  const found = list.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error('Edge not found. Set EDGE_PATH to your Edge executable.');
  return found;
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
    };
    ws.onclose = () => {
      for (const p of this.pending.values()) p.reject(new Error('Browser connection closed'));
      this.pending.clear();
    };
  }
  static connect(url) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.onopen = () => resolve(new CDP(ws));
      ws.onerror = () => reject(new Error('Cannot connect to Chrome'));
    });
  }
  send(method, params = {}) {
    if (this.ws.readyState !== 1) return Promise.reject(new Error('Browser connection closed'));
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

class WebElement {
  constructor(driver, objectId) {
    this.driver = driver;
    this.objectId = objectId;
  }
  async _call(fn, ...args) {
    const r = await this.driver.cdp.send('Runtime.callFunctionOn', {
      objectId: this.objectId,
      functionDeclaration: fn,
      arguments: args.map((value) => ({ value })),
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  async click() {
    const deadline = Date.now() + this.driver.timeout;
    let p;
    while (true) {
      p = await this._call(`function () {
        this.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        const b = this.getBoundingClientRect();
        const x = b.left + b.width / 2, y = b.top + b.height / 2;
        const top = document.elementFromPoint(x, y);
        if (!b.width || !b.height) return { error: 'element is not visible' };
        if (this.disabled) return { error: 'element is disabled' };
        if (top !== this && !this.contains(top)) return { error: 'element is covered by another element' };
        return { x, y };
      }`);
      if (!p.error) break;
      if (Date.now() > deadline) throw new Error(`Cannot click: ${p.error}`);
      await sleep(100);
    }
    const base = { x: p.x, y: p.y, button: 'left', clickCount: 1 };
    await this.driver.cdp.send('Input.dispatchMouseEvent', { ...base, type: 'mousePressed' });
    await this.driver.cdp.send('Input.dispatchMouseEvent', { ...base, type: 'mouseReleased' });
  }
  async sendKeys(text) {
    await this._call('function () { this.focus(); }');
    await this.driver.cdp.send('Input.insertText', { text });
  }
  async press(key) {
    const k = KEYS[key];
    if (!k) throw new Error(`Unsupported key: ${key}`);
    await this._call('function () { this.focus(); }');
    const base = { key, code: key, windowsVirtualKeyCode: k.keyCode };
    await this.driver.cdp.send('Input.dispatchKeyEvent', { ...base, type: 'keyDown', text: k.text });
    await this.driver.cdp.send('Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
  }
  clear() {
    return this._call(`function () {
      this.value = '';
      this.dispatchEvent(new Event('input', { bubbles: true }));
      this.dispatchEvent(new Event('change', { bubbles: true }));
    }`);
  }
  select(value) {
    return this._call(`function (v) {
      const o = [...this.options].find(o => o.value === v || o.text.trim() === v);
      if (!o) throw new Error('Option not found: ' + v);
      this.value = o.value;
      this.dispatchEvent(new Event('input', { bubbles: true }));
      this.dispatchEvent(new Event('change', { bubbles: true }));
    }`, value);
  }
  getText() { return this._call('function () { return this.innerText.trim(); }'); }
  getValue() { return this._call('function () { return this.value; }'); }
  getAttribute(name) { return this._call('function (n) { return this.getAttribute(n); }', name); }
  isEnabled() { return this._call('function () { return !this.disabled; }'); }
  isSelected() { return this._call('function () { return !!(this.checked || this.selected); }'); }
  isDisplayed() {
    return this._call('function () { return this.checkVisibility({ visibilityProperty: true }); }');
  }
}

class WebDriver {
  static async launch({ headless = process.env.HEADED !== '1', timeout = 5000 } = {}) {
    const d = new WebDriver();
    d.timeout = timeout;
    d.profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-selenium-'));
    const args = [
      '--remote-debugging-port=0', `--user-data-dir=${d.profile}`,
      '--no-first-run', '--no-default-browser-check', '--window-size=1280,800',
    ];
    if (headless) args.push('--headless=new');
    if (process.getuid?.() === 0 || process.env.CI) args.push('--no-sandbox');
    d.proc = spawn(findChrome(), [...args, 'about:blank'], { stdio: 'ignore' });
    d.exited = new Promise((r) => { d.proc.once('exit', r); d.proc.once('error', r); });
    try {
      const portFile = path.join(d.profile, 'DevToolsActivePort');
      let page;
      for (const end = Date.now() + 15000; !page; await sleep(100)) {
        if (Date.now() > end || d.proc.exitCode !== null) throw new Error('Chrome did not start');
        if (!fs.existsSync(portFile)) continue;
        const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
        if (!port) continue;
        const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => []);
        page = targets.find((t) => t.type === 'page');
      }
      d.cdp = await CDP.connect(page.webSocketDebuggerUrl);
      await d.cdp.send('Page.enable');
      return d;
    } catch (e) {
      await d.quit();
      throw e;
    }
  }

  async get(url) {
    const r = await this.cdp.send('Page.navigate', { url });
    if (r.errorText) throw new Error(`Cannot open ${url}: ${r.errorText}`);
    await sleep(100);
    await this._waitLoad();
  }
  async refresh() {
    await this.cdp.send('Page.reload');
    await sleep(300);
    await this._waitLoad();
  }
  _waitLoad() {
    return this.waitUntil(() => this.executeScript('return document.readyState === "complete"'),
      'page did not finish loading', 30000);
  }

  async executeScript(code) {
    const r = await this.cdp.send('Runtime.evaluate', {
      expression: `(() => { ${code} })()`, returnByValue: true, awaitPromise: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  getTitle() { return this.executeScript('return document.title'); }
  getCurrentUrl() { return this.executeScript('return location.href'); }

  async findElements(by) {
    const v = JSON.stringify(by.value);
    const expression = by.type === 'xpath'
      ? `(() => { const s = document.evaluate(${v}, document, null, 7, null);
           return Array.from({ length: s.snapshotLength }, (_, i) => s.snapshotItem(i)); })()`
      : `Array.from(document.querySelectorAll(${v}))`;
    const r = await this.cdp.send('Runtime.evaluate', { expression });
    if (r.exceptionDetails) throw new Error(`Invalid selector: ${by.value}`);
    const { result } = await this.cdp.send('Runtime.getProperties', {
      objectId: r.result.objectId, ownProperties: true,
    });
    return result.filter((p) => /^\d+$/.test(p.name)).map((p) => new WebElement(this, p.value.objectId));
  }
  // Waits automatically until the element exists.
  findElement(by, timeout = this.timeout) {
    return this.waitUntil(async () => (await this.findElements(by))[0],
      `element not found: ${by.value}`, timeout);
  }

  async waitUntil(condition, message = 'condition not met', timeout = this.timeout) {
    const end = Date.now() + timeout;
    let last;
    do {
      try {
        const v = await condition();
        if (v) return v;
      } catch (e) {
        if (/Invalid selector|connection closed/.test(e.message)) throw e;
        last = e;
      }
      await sleep(100);
    } while (Date.now() < end);
    throw new Error(`Timeout after ${timeout}ms: ${message}${last ? ` (${last.message})` : ''}`);
  }

  async screenshot(file) {
    const { data } = await this.cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
  }
  sleep(ms) { return sleep(ms); }

  async quit() {
    this.cdp?.ws.close();
    this.proc.kill();
    await Promise.race([this.exited, sleep(3000)]);
    try { fs.rmSync(this.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
}

module.exports = { WebDriver, WebElement, By };
