import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { fixedHTML } from './history.mjs';
import { offlineHTML } from './offline.mjs';
import { isAllowedPreviewFile } from './preview.mjs';
import { validateDirectoryNames } from './directory-names.mjs';

const require = createRequire(import.meta.url);
const { messages, detectLanguage } = require('../locales.js');
const calc = require('../calc.js');
const read = file => readFileSync(file,'utf8').replaceAll('\r\n','\n');

test('no duplicate HTML element IDs', () => {
  const html = read('index.html');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  const seen = new Set();
  const dups = [];
  for (const id of ids) {
    if (seen.has(id)) dups.push(id);
    seen.add(id);
  }
  assert.deepEqual(dups, [], 'Duplicate IDs: ' + dups.join(', '));
});

test('manual update instructions require a visible update control', () => {
  const page = read('index.html');
  assert.match(page, /id="update"[^>]*hidden[^>]*>[^<]*<\/button>\s*<p data-text="browserUpdates"/);
  assert.match(read('style.css'), /#update\[hidden\]\s*\{\s*display:\s*none/);
  assert.match(page, /id="offline"[\s\S]*?<\/a>\s*<p data-text="downloadHelp"/);
  assert.doesNotMatch(read('offline.html'), /data-text="(?:updates|browserUpdates|downloadHelp)"/);
});

test('Beta bilingual locales (en, zh-TW) are complete and fallback cleanly', () => {
  assert.deepEqual(Object.keys(messages).sort(), ['en', 'zh-TW']);
  const page = read('index.html');
  for (const [lang, t] of Object.entries(messages)) {
    assert.equal(detectLanguage([lang]), lang);
    for (const field of Object.keys(messages.en)) assert.ok(t[field]?.trim(), lang + ' ' + field);
    for (const [, field] of page.matchAll(/data-(?:text|rich)="([^"]+)"/g)) assert.ok(t[field], lang + ' ' + field);
  }
  assert.equal(detectLanguage(['pl-PL', 'zh-TW']), 'en');
  assert.equal(detectLanguage(['zh-Hant-CN']), 'zh-TW');
  assert.equal(detectLanguage(['zh-HK']), 'zh-TW');
  assert.equal(detectLanguage(['zh-Hans-TW']), 'en');
  assert.equal(detectLanguage([], 'en-US'), 'en');
});

test('one portable offline HTML with same version, full license, and only R042 directory link', () => {
  const html = read('offline.html');
  assert.equal(html, offlineHTML(), 'Rebuild with node tools/offline.mjs');
  assert.ok(html.includes(read('LICENSE').trimEnd()));
  assert.match(read('version.js').trim(), /^const RELEASE = 'v(?:\d{3}|[1-9]\d{3,})';$/);
  assert.ok(html.includes(read('version.js').trim()));
  const stripped = html.replace(/<a\s+id="moreAppsLink"\s+href="https:\/\/peterkuo\.github\.io\/webApps\/"\s+target="_blank"\s+rel="noopener noreferrer"[^>]*>[^<]*<\/a>/g, '');
  assert.doesNotMatch(String(stripped).replace(/<a id="feedback" href="https:\/\/peterkuo\.github\.io\/webApps\/feedback\/\?[^"]*" target="_blank" rel="noopener noreferrer" data-text="feedback">[^<]*<\/a>/g, ''), /(?:href|src)\s*=|goatcounter|google-site-verification/i);
  assert.match(html, /id="moreAppsLink"/);
  assert.match(html, /by TaiOne/);
  assert.doesNotMatch(read('style.css'), /@import\b|url\(/i);
  assert.match(read('index.html'), /href="\.\/offline\.html" download=/);
  assert.doesNotMatch(html, /data-text="updates"|serviceWorker|location\.reload|id="offline"|id="update"|\bfetch\(/);
});

test('keyboard shortcuts trigger the download link', () => {
  let keydown, calls = 0;
  runInNewContext(read('download.js'), {document:{
    addEventListener(type,fn) { if (type==='keydown') keydown=fn; },
    getElementById(id) { assert.equal(id,'offline');return {click(){calls++;}}; }
  }});
  for (const [ctrlKey,metaKey] of [[false,true],[true,false],[false,false]]) {
    keydown({ctrlKey,metaKey,key:'s',cancelable:true,preventDefault(){}});
  }
  assert.equal(calls,2);
});

test('cache and home screen assets are local and allowed by preview server', () => {
  const files = new Set();
  const self = {registration:{scope:'https://example.org/project/'},addEventListener(){}};
  runInNewContext(read('sw.js')+'\nfor (const f of files) seen.add(f);',
    { self, seen:files, importScripts(){}, RELEASE:'test' });
  for (const f of files) {
    assert.ok(f.startsWith('./') && existsSync(f), f);
    if (f !== './') assert.ok(isAllowedPreviewFile(f.slice(2)), 'preview.mjs must allow ' + f);
  }
  for (const [,url] of read('index.html').matchAll(/(?:href|src)="(\.\/[^"]+)"/g)) assert.ok(files.has(url), url);
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.scope, './');
  assert.equal(manifest.start_url, './');
  for (const icon of manifest.icons) assert.ok(files.has(icon.src), icon.src);
});

test('localized public directory names cover all 18 locales', () => {
  const names = JSON.parse(read('tools/directory-names.json'));
  assert.equal(Object.keys(names).length, 18);
  validateDirectoryNames(names, 'mortgage-lab');
});

test('one public GoatCounter visit, isolated from private URLs and offline use', () => {
  const entry = 'https://peterkuo.github.io/mortgage-lab/';
  const code = read('site.js').split('// Count public page visits only.')[1].split('// End page count.')[0];
  function simulate(url, online = true, frame = false) {
    const hits = [], handlers = new Set();
    const document = {
      visibilityState: 'hidden', title: 'private',
      addEventListener: (_, fn) => handlers.add(fn),
      removeEventListener: (_, fn) => handlers.delete(fn)
    };
    const self = {};
    runInNewContext(code.slice(code.indexOf('\n')), {
      location:new URL(url), navigator:{onLine:online}, window:{self,top:frame ? {} : self},
      document, fetch:(u,options) => { hits.push([new URL(u),options]); return Promise.reject(Error('blocked')); }
    });
    assert.equal(hits.length,0);
    document.visibilityState = 'visible';
    for (let i=0; i<2; i++) for (const fn of handlers) fn();
    return hits;
  }
  for (const suffix of ['?lang=zh-TW#p=15000000','index.html']) {
    const hits = simulate(entry+suffix);
    assert.equal(hits.length,1);
    const [[u,options]] = hits;
    assert.equal(u.origin+u.pathname,'https://taione.goatcounter.com/count');
    assert.deepEqual([...u.searchParams.keys()],['p','t','rnd']);
    assert.equal(u.searchParams.get('p'),'/mortgage-lab/');
    assert.equal(u.searchParams.get('t'),'mortgage-lab');
    assert.equal(options.credentials,'omit');
    assert.equal(options.referrerPolicy,'origin');
  }
  for (const addr of ['file:///mortgage-lab/index.html','http://localhost/mortgage-lab/',
    'https://example.org/mortgage-lab/',entry+'other.html',entry+'offline.html',entry+'nested/']) {
    assert.equal(simulate(addr).length,0);
  }
  assert.equal(simulate(entry,false).length,0);
  assert.equal(simulate(entry,true,true).length,0);
});

test('archive index is valid and archive builder enforces CSP and R042-only link', () => {
  const rows = JSON.parse(read('history/index.json'));
  const blocked = JSON.parse(read('tools/blocked-versions.json'));
  assert.ok(Array.isArray(rows) && Array.isArray(blocked));
  assert.deepEqual(readdirSync('history').sort(), ['index.json', ...rows.map(r => r.version + '.html')].sort());
  const html = read('offline.html'), license = read('LICENSE');
  const version = html.match(/const RELEASE = '(v\d+)';/)[1];
  assert.match(fixedHTML(html, version, license), /Content-Security-Policy/);
  assert.throws(() => fixedHTML(html + '<a href="https://evil.example/">x</a>', version, license));
  assert.throws(() => fixedHTML(html + 'fetch(url)', version, license));
  assert.throws(() => fixedHTML(html, version, ''));
  assert.throws(() => fixedHTML(html + 'localStorage.clear()', version, license));
});

test('MortgageCalc: zero-arbitrage parity across methods and grace periods', () => {
  for (const method of ['equal_payment', 'equal_principal']) {
    for (const graceYears of [0, 3, 5]) {
      const rate = 2.4;
      const effectiveBreakEven = (Math.pow(1 + rate / 100 / 12, 12) - 1) * 100;
      const res = calc.simulate({
        principal: 10000000,
        rate,
        years: 30,
        method,
        graceYears,
        extraMonthly: 15000,
        lumpSum: 500000,
        lumpYear: 4,
        etfReturn: Math.round(effectiveBreakEven * 1000) / 1000
      });
      // Allow tiny delta purely from 3-decimal rounding of breakEvenEtfAnnual
      const exactDiff = Math.abs(res.summary.finalInvestNet - res.summary.finalPrepayNet);
      assert.ok(exactDiff < 3500, `${method} g=${graceYears} parity drift=${exactDiff}`);
      assert.equal(res.monthly[res.monthly.length - 1].baseBalance, 0);
      assert.equal(res.monthly[res.monthly.length - 1].prepayBalance, 0);
      assert.ok(res.summary.interestSaved > 0);
      assert.ok(res.summary.monthsSaved > 0);
    }
  }
});

test('MortgageCalc: grace period shock, 0% rate, equal principal, and CSV BOM', () => {
  const twDefault = calc.simulate(calc.DEFAULTS);
  assert.equal(Math.round(twDefault.summary.graceMonthlyPayment), 18333);
  assert.ok(twDefault.summary.postGraceMonthlyPayment > 40000);
  assert.ok(twDefault.summary.graceJumpPercent > 120);
  assert.equal(twDefault.summary.winner, 'etf');
  assert.ok(twDefault.summary.crossoverYear === null || twDefault.summary.crossoverYear >= 1);

  const zero = calc.simulate({ principal: 1200000, rate: 0, years: 10, graceYears: 2, extraMonthly: 0, lumpSum: 0, etfReturn: 0 });
  assert.equal(zero.summary.graceMonthlyPayment, 0);
  assert.equal(Math.round(zero.summary.postGraceMonthlyPayment), 12500); // 1.2M / 96 months
  assert.equal(zero.summary.baseTotalInterest, 0);
  assert.equal(zero.monthly[zero.monthly.length - 1].baseBalance, 0);

  const ep = calc.simulate({ principal: 10000000, rate: 2.2, years: 20, method: 'equal_principal', graceYears: 0, extraMonthly: 0, lumpSum: 0 });
  assert.ok(ep.monthly[0].basePayment > ep.monthly[ep.monthly.length - 1].basePayment);
  assert.equal(ep.monthly[ep.monthly.length - 1].baseBalance, 0);

  const firstHome = calc.PRESETS.find(p => p.id === 'firstHome40');
  assert.equal(firstHome?.afterGrace, true);

  const headers = ['Year', 'Base', 'Pri', 'Int', 'BaseBal', 'PrePay', 'PreInt', 'PreBal', 'PreETF', 'ETF', 'NetPre', 'NetETF', 'Delta'];
  const csvYear = calc.buildCsv(twDefault, headers, 'yearly');
  assert.ok(csvYear.startsWith('\uFEFF'));
  const csvLines = csvYear.trim().split('\r\n');
  assert.equal(csvLines.length, 31); // header + 30 years
  assert.equal(csvLines[0].split(',').length, 13);
  assert.equal(csvLines[30].split(',').length, 13);
  assert.ok(Number(csvLines[30].split(',')[8]) > 0); // prepayEtf column populated
  const csvMonth = calc.buildCsv(twDefault, headers, 'monthly');
  assert.equal(csvMonth.trim().split('\r\n').length, 361); // header + 360 months
});

test('reserve extra space below top inset and check mobile language selector width', () => {
  assert.match(read('index.html'), /viewport-fit=cover/);
  const css = read('style.css');
  assert.match(css, /calc\(env\(safe-area-inset-top,\s*0px\) \+ var\(--top-gap\)\)/);
  assert.match(css, /#language\s*\{[^}]*min-width:\s*max\(7\.4rem,\s*112px\)/);
  assert.match(css, /#language\s*\{[^}]*white-space:\s*nowrap/);
});
