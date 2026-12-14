/* Browser-level regression contract for the built public website. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const tools = process.env.FOOTER_BROWSER_TOOLS;
if (!tools) throw new Error('Set FOOTER_BROWSER_TOOLS to the isolated node_modules directory.');
const { chromium } = require(path.join(tools, 'playwright'));
const axePath = require.resolve(path.join(tools, 'axe-core', 'axe.min.js'));
const root = path.resolve(__dirname, '../build');
const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.woff2':'font/woff2' };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (file !== root && !file.startsWith(root + path.sep)) {
      res.writeHead(403).end(); return;
    }
    try { if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html'); }
    catch { if (path.extname(file)) { res.writeHead(404).end(); return; } file = path.join(root, 'index.html'); }
    let body;
    try { body = await fs.readFile(file); }
    catch { if (path.extname(url.pathname)) { res.writeHead(404).end(); return; } file = path.join(root, 'index.html'); body = await fs.readFile(file); }
    res.writeHead(200, {'Content-Type': mime[path.extname(file)] || 'application/octet-stream'}).end(body);
  } catch { res.writeHead(500).end(); }
});

// Keep locator identity stable while aria-expanded changes during keyboard activation.
async function setDisclosures(footer, expanded, exceptName) {
  const names = ['Popular Travel','Explore','Travel Help','Legal','Contact Us'];
  for (const name of names) {
    if (name === exceptName) continue;
    const toggle = footer.getByRole('button', {name, exact:true});
    if (await toggle.getAttribute('aria-expanded') !== String(expanded)) {
      await toggle.press('Enter', {timeout:5000});
      assert.equal(await toggle.getAttribute('aria-expanded'), String(expanded), name + ' disclosure state');
    }
  }
}

async function auditFooter(page, footer, label) {
  await footer.scrollIntoViewIfNeeded();
  if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({path:axePath});
  const results = await page.evaluate(() => axe.run('footer.footer', {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}}));
  const violations = results.violations.map(v => ({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary,checks:n.any.map(c=>({id:c.id,data:c.data}))}))}));
  if (violations.length) {
    const styles = await footer.evaluate(el => {
      const style = n => { const s = getComputedStyle(n); return {element:n.tagName,classes:n.className,color:s.color,fill:s.webkitTextFillColor,background:s.backgroundColor,image:s.backgroundImage,opacity:s.opacity}; };
      return {theme:document.documentElement.dataset.ftTheme,footer:style(el),container:style(el.querySelector('.container')),samples:[...el.querySelectorAll('h2,button span,address,p,a')].filter(n=>n.getClientRects().length).map(style)};
    });
    throw new Error(label + ' axe violations: ' + JSON.stringify(violations) + '\nComputed footer colors: ' + JSON.stringify(styles));
  }
}

async function run() {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  try {
    for (const theme of ['light','dark']) {
      const context = await browser.newContext({ colorScheme: theme, reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
      await context.addInitScript(value => { localStorage.setItem('faretransit-ui-theme', value); sessionStorage.setItem('ft-support-greeting-seen','1'); }, theme);
      // Do not send test traffic or personal information to production or third parties.
      await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
      const page = await context.newPage();
      for (const route of ['/flights','/hotels','/car-rentals','/contact']) {
        try {
        await page.goto(origin + route, { waitUntil:'domcontentloaded' });
        const footer = page.locator('footer.footer');
        await footer.waitFor({state:'visible'});
        await page.waitForFunction(value => document.documentElement.dataset.ftTheme === value, theme);
        for (const width of (route === '/flights' ? [320,375,390,430,640,641,768,820,960,961,1024,1440,1920] : [375,820,1440])) {
          const label = route + ' ' + theme + ' ' + width + 'px';
          try {
          await page.setViewportSize({width,height:900});
          // Start each mobile assertion with closed panels, even after an earlier failure.
          if (width <= 640) await setDisclosures(footer, false);

          const popular = footer.getByRole('heading', {name:'Popular Travel',exact:true});
          assert.equal(await popular.count(),1, route + ' popular heading');
          const metrics = await footer.evaluate(el => {
            const content=el.querySelector('.footer-content'), cs=getComputedStyle(content);
            return {display:cs.display,columns:cs.gridTemplateColumns.split(' ').length,overflow:el.scrollWidth-el.clientWidth,links:el.querySelectorAll('a[href^="/"]').length};
          });
          assert.equal(metrics.links,25, 'all original links: ' + route);
          assert.ok(metrics.overflow <= 1, 'footer overflow: ' + route + ' ' + width);
          if (width <= 640) {
            assert.equal(metrics.display,'flex');
            const button = footer.getByRole('button',{name:'Contact Us',exact:true});
            assert.equal(await button.getAttribute('aria-expanded'),'false');
            const buttonHeight = await button.evaluate(e=>e.getBoundingClientRect().height);
            assert.ok(buttonHeight >= 44, route + ' ' + theme + ' ' + width + 'px Contact Us button height: ' + buttonHeight);
            const panelId = await button.getAttribute('aria-controls');
            const panel = footer.locator('[id=' + JSON.stringify(panelId) + ']');
            assert.equal(await panel.isVisible(),false);
            await button.focus(); await page.keyboard.press('Enter');
            await panel.waitFor({state:'visible'});
            assert.equal(await button.getAttribute('aria-expanded'),'true');
            const mail = panel.getByRole('link',{name:'support@faretransit.com'});
            assert.equal(await mail.getAttribute('href'),'mailto:support@faretransit.com');
            const mailHeight = await mail.evaluate(e=>e.getBoundingClientRect().height);
            assert.ok(mailHeight >= 44, route + ' ' + theme + ' ' + width + 'px email link height: ' + mailHeight);
            assert.equal(await panel.locator('address').isVisible(),true);
            await mail.focus();
            assert.notEqual(await mail.evaluate(e=>getComputedStyle(e).outlineStyle),'none');
            if (width === 375) {
              // Audit every link and heading, not only the contact panel.
              await setDisclosures(footer, true);
              try { await auditFooter(page, footer, label); }
              finally { await setDisclosures(footer, false, 'Contact Us'); }
            }
            await button.focus(); await page.keyboard.press('Space');
            await panel.waitFor({state:'hidden'});
            assert.equal(await button.getAttribute('aria-expanded'),'false');
          } else {
            assert.equal(metrics.display,'grid');
            assert.equal(metrics.columns,width <= 960 ? 2 : 4);
            assert.equal(await footer.getByRole('button',{name:'Contact Us',exact:true}).count(),0);
            assert.equal(await footer.locator('address').isVisible(),true);
            if(width === 1440){
              await auditFooter(page, footer, label);
            }
          }
          const trigger = page.locator('.ft-support-widget__trigger');
          if (await trigger.isVisible()) {
            const shape=await trigger.evaluate(e=>({w:e.offsetWidth,h:e.offsetHeight,r:getComputedStyle(e).borderTopLeftRadius}));
            assert.equal(shape.w,shape.h);
            assert.ok(shape.r === '50%' || parseFloat(shape.r)>=shape.w/2, 'launcher is circular');
            const clearance=await page.locator('#root').evaluate(e=>parseFloat(getComputedStyle(e).paddingBottom));
            assert.ok(clearance>=84,'launcher clearance');
          }
          } catch (error) {
            failures.push(label + ': ' + (error.stack || error.message));
            console.error(failures[failures.length - 1]);
          }
        }
        } catch (error) {
          failures.push(route + ' ' + theme + ': ' + (error.stack || error.message));
          console.error(failures[failures.length - 1]);
        }
      }
      await context.close();
    }
    if (failures.length) throw new Error(failures.length + ' footer browser cases failed (see diagnostics above)');
    console.log('Shared footer browser contract: PASS');
  } finally { await browser.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
