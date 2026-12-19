# Mini Selenium

Web automation testing in JavaScript. No dependencies. Needs Node.js 22+ and Google Chrome.

## Run
```bash
node run.js                        # run all tests in tests/
node run.js tests/login.test.js    # run one file
HEADED=1 node run.js               # show the browser (Mac/Linux)
$env:HEADED=1; node run.js         # show the browser (Windows PowerShell)
```
If Chrome is in an unusual location, set `CHROME_PATH`.

## Write a test
Create `tests/search.test.js`:
```js
test('search product', async (driver) => {
  await driver.get('http://localhost:3000');
  const input = await driver.findElement(By.id('search'));
  await input.sendKeys('shoes');
  await input.press('Enter');
  const title = await driver.findElement(By.css('.result-title'));
  assert.equal(await title.getText(), 'Shoes');
});
```
`test`, `By`, `assert` are global. Each test gets a fresh browser.
A failed test saves a screenshot in `screenshots/`.

## API
| Need | Code |
|---|---|
| Open page / reload | `driver.get(url)` / `driver.refresh()` |
| Find one (waits up to 5s) | `driver.findElement(By.css('.btn'))` |
| Find many (no wait) | `driver.findElements(By.css('li'))` |
| Locators | `By.id` `By.name` `By.css` `By.xpath` |
| Click | `el.click()` |
| Type / clear | `el.sendKeys('text')` / `el.clear()` |
| Press key | `el.press('Enter')` (also Tab, Escape, Backspace) |
| Dropdown | `el.select('Admin')` |
| Read | `el.getText()` `el.getValue()` `el.getAttribute('href')` |
| State | `el.isDisplayed()` `el.isEnabled()` `el.isSelected()` |
| Page info | `driver.getTitle()` / `driver.getCurrentUrl()` |
| Wait for condition | `driver.waitUntil(async () => ..., 'message')` |
| Run JS in page | `driver.executeScript('return location.host')` |
| Screenshot | `driver.screenshot('home.png')` |

## Limits
Chrome only, one tab, no iframes, file uploads or alert dialogs, runs tests one by one.
