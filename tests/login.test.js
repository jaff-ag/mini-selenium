const path = require('path');
const { pathToFileURL } = require('url');
const URL_APP = pathToFileURL(path.join(__dirname, '../demo/index.html')).href;

async function login(driver, email, password) {
  await driver.get(URL_APP);
  await (await driver.findElement(By.id('email'))).sendKeys(email);
  await (await driver.findElement(By.name('password'))).sendKeys(password);
  await (await driver.findElement(By.xpath('//button[text()="Sign in"]'))).click();
}

async function waitForText(driver, expected) {
  const msg = await driver.findElement(By.css('#message'));
  await driver.waitUntil(async () => (await msg.getText()) === expected, `message should be "${expected}"`);
}

test('page has the correct title', async (driver) => {
  await driver.get(URL_APP);
  assert.equal(await driver.getTitle(), 'Demo Login');
});

test('login with valid account', async (driver) => {
  await login(driver, 'admin@test.com', 'secret');
  await waitForText(driver, 'Welcome, User');
});

test('login with wrong password', async (driver) => {
  await login(driver, 'admin@test.com', 'nope');
  await waitForText(driver, 'Wrong email or password');
});

test('login as admin role, submit with Enter', async (driver) => {
  await driver.get(URL_APP);
  await (await driver.findElement(By.id('email'))).sendKeys('admin@test.com');
  await (await driver.findElement(By.id('role'))).select('Admin');
  const pass = await driver.findElement(By.name('password'));
  await pass.sendKeys('secret');
  await pass.press('Enter');
  await waitForText(driver, 'Welcome, Admin');
});
