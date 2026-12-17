const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.md': 'text/markdown', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(fs.readFileSync(f));
});
(async () => {
  await new Promise(r => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const pg = await b.newPage();
  await pg.setViewport({ width: 390, height: 800 });
  const errs = [];
  pg.on('pageerror', e => errs.push(e.message));
  pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await pg.goto(url, { waitUntil: 'networkidle0' });
  const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
  ok(await pg.$('.menu'), 'etusivu latautuu');
  for (const lang of ['saksa', 'englanti', 'italia']) {
    await pg.click(`[data-a=lang][data-id=${lang}]`);
    await pg.click('[data-a=start][data-m=daily]');
    let done = 0;
    for (let k = 0; k < 40; k++) {
      if (await pg.$('.summary')) break;
      // vastataan joka tehtävään: oikein tai väärin vaihdellen
      if (await pg.$('.opt')) await pg.click('.opt');
      else if (await pg.$('#ans')) { await pg.type('#ans', k % 2 ? 'xyz' : 'a'); await pg.click('[data-a=chk]'); }
      else if (await pg.$('.tok:not(.used)')) {
        const n = (await pg.$$('.bank .tok')).length;
        for (let i = 0; i < n; i++) { const t = await pg.$('.bank .tok:not(.used):not([disabled])'); if (t) await t.click(); }
        await pg.click('[data-a=chk]');
      } else if (await pg.$('[data-a=self]')) await pg.click('[data-a=self][data-ok="1"]');
      else if (await pg.$('[data-a=mic]')) await pg.click('[data-a=self][data-ok="0"]').catch(() => {});
      await pg.waitForSelector('#nextbtn, .summary', { timeout: 3000 }).catch(() => {});
      if (await pg.$('#nextbtn')) { await pg.click('#nextbtn'); done++; }
    }
    ok(await pg.$('.summary'), lang + ': harjoitus päättyy yhteenvetoon (' + done + ' tehtävää)');
    await pg.click('[data-a=home]');
  }
  await pg.click('[data-a=flash]');
  ok(await pg.$('[data-a=reveal]'), 'korttikertaus alkaa');
  await pg.click('[data-a=reveal]'); await pg.click('[data-a=rate][data-r=good]');
  await pg.click('[data-a=quit]');
  await pg.click('[data-a=go][data-v=list]');
  await pg.type('#q', 'kala');
  ok((await pg.$$('.wl li')).length >= 1, 'sanalistan haku');
  await pg.click('[data-a=home]');
  await pg.click('[data-a=go][data-v=tips]');
  ok(await pg.$('.tips'), 'muistilista');
  const saved = await pg.evaluate(() => JSON.parse(localStorage.getItem('kielikoulu.v1')));
  ok(Object.keys(saved.cards).length > 10 && saved.stats.xp > 0, 'edistyminen tallentuu (' + Object.keys(saved.cards).length + ' korttia, ' + saved.stats.xp + ' XP)');
  await pg.reload({ waitUntil: 'networkidle0' });
  const xpTxt = await pg.$eval('.stats', e => e.textContent);
  ok(/XP/.test(xpTxt) && !/⭐ 0 /.test(xpTxt), 'tila säilyy uudelleenlatauksessa');
  await pg.screenshot({ path: '/tmp/home.png' });
  ok(errs.length === 0, 'ei konsolivirheitä ' + JSON.stringify(errs));
  await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
