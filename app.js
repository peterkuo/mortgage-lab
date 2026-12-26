'use strict';

(() => {
  const el = id => document.getElementById(id);
  const langKey = 'mortgage-lab.language';
  const stateKey = 'mortgage-lab.state';
  const SCHEMA_VERSION = 1;

  const { DEFAULTS, PRESETS, normalizeParams, simulate, buildCsv } = globalThis.MortgageCalc;

  // Global error escape hatch
  function showFatalBanner() {
    const banner = el('errorBanner');
    if (banner) banner.hidden = false;
  }
  window.addEventListener('error', showFatalBanner);
  window.addEventListener('unhandledrejection', showFatalBanner);
  el('errorReset').onclick = () => {
    try { localStorage.removeItem(stateKey); } catch {}
    state = { ...DEFAULTS };
    activeTab = 'net';
    hoveredYear = null;
    if (el('errorBanner')) el('errorBanner').hidden = true;
    if (location.protocol !== 'file:') {
      location.replace(location.pathname + location.search);
    } else {
      syncInputsFromState();
      recalculateAndRender();
    }
  };

  // Language initialization
  const languageSelect = el('language');
  let choice = matchLanguage(new URLSearchParams(location.search).get('lang'));
  if (!choice) {
    try { choice = matchLanguage(localStorage.getItem(langKey)); } catch {}
  }
  languageSelect.add(new Option('', 'auto'));
  for (const [code, text] of Object.entries(messages)) {
    languageSelect.add(new Option(text.name, code));
  }

  // State loading (defaults <- saved <- URL hash)
  let state = { ...DEFAULTS };
  let activeTab = 'net';
  let scheduleMode = 'yearly';
  let lastResult = null;
  let hoveredYear = null;
  let toastTimer = null;
  let chartHover = null;

  function loadSaved() {
    try {
      const raw = localStorage.getItem(stateKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.schemaVersion === SCHEMA_VERSION && parsed.params) {
        state = normalizeParams(parsed.params);
        if (['net', 'bal', 'bar'].includes(parsed.tab)) activeTab = parsed.tab;
      }
    } catch {}
  }

  function parseHash() {
    const raw = location.hash.replace(/^#/, '');
    if (!raw) return false;
    const params = new URLSearchParams(raw);
    const next = { ...state };
    let touched = false;
    const mapNum = { p: 'principal', r: 'rate', y: 'years', g: 'graceYears', em: 'extraMonthly', ls: 'lumpSum', ly: 'lumpYear', er: 'etfReturn' };
    for (const [shortKey, field] of Object.entries(mapNum)) {
      if (params.has(shortKey)) {
        const val = Number(params.get(shortKey));
        if (Number.isFinite(val)) { next[field] = val; touched = true; }
      }
    }
    if (params.has('m')) {
      const m = params.get('m');
      if (m === 'ep') { next.method = 'equal_principal'; touched = true; }
      else if (m === 'eq') { next.method = 'equal_payment'; touched = true; }
    }
    if (params.has('ag')) {
      next.afterGrace = params.get('ag') === '1';
      touched = true;
    }
    if (params.has('u')) {
      const u = params.get('u');
      if (u === 'wan' || u === 'full') { next.unit = u; touched = true; }
    }
    if (params.has('tab')) {
      const tab = params.get('tab');
      if (['net', 'bal', 'bar'].includes(tab)) activeTab = tab;
    }
    if (touched) state = normalizeParams(next);
    return touched;
  }

  function saveState() {
    try {
      localStorage.setItem(stateKey, JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        params: state,
        tab: activeTab
      }));
    } catch {}
  }

  function buildShareHash() {
    const q = new URLSearchParams();
    q.set('p', String(state.principal));
    q.set('r', String(state.rate));
    q.set('y', String(state.years));
    q.set('m', state.method === 'equal_principal' ? 'ep' : 'eq');
    q.set('g', String(state.graceYears));
    q.set('em', String(state.extraMonthly));
    q.set('ls', String(state.lumpSum));
    q.set('ly', String(state.lumpYear));
    if (state.afterGrace) q.set('ag', '1');
    q.set('er', String(state.etfReturn));
    q.set('u', state.unit);
    if (activeTab !== 'net') q.set('tab', activeTab);
    return '#' + q.toString();
  }

  function currentLang() {
    return choice || detectLanguage(navigator.languages, navigator.language);
  }

  function t(key, vars) {
    const dict = messages[currentLang()] || messages.en;
    let text = dict[key] ?? messages.en[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replaceAll('{' + k + '}', String(v));
      }
    }
    return text;
  }

  // Safely render **bold** spans without innerHTML
  function renderRich(node, text) {
    node.replaceChildren();
    const parts = String(text).split(/(\*\*[^*]+\*\*)/g);
    for (const part of parts) {
      if (part.startsWith('**') && part.endsWith('**')) {
        const strong = document.createElement('strong');
        strong.textContent = part.slice(2, -2);
        node.append(strong);
      } else if (part) {
        node.append(document.createTextNode(part));
      }
    }
  }

  function fmtMoney(amount, compact = false) {
    const lang = currentLang();
    const abs = Math.abs(amount);
    const sign = amount < -0.5 ? '−' : '';
    if (lang === 'zh-TW') {
      if (compact && abs >= 10000) {
        const wan = abs / 10000;
        const decimals = wan >= 100 ? 0 : (wan >= 10 ? 1 : 2);
        return sign + 'NT$' + wan.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: decimals }) + '萬';
      }
      return sign + 'NT$' + Math.round(abs).toLocaleString('en-US');
    }
    if (compact) {
      if (abs >= 1e6) return sign + '$' + (abs / 1e6).toFixed(2) + 'M';
      if (abs >= 1e3) return sign + '$' + Math.round(abs / 1e3).toLocaleString('en-US') + 'k';
    }
    return sign + '$' + Math.round(abs).toLocaleString('en-US');
  }

  function fmtDuration(months) {
    const y = Math.floor(months / 12);
    const m = months % 12;
    const ys = t('yrShort');
    const ms = t('moShort');
    if (y === 0) return m + ' ' + ms;
    if (m === 0) return y + ' ' + ys;
    return y + ' ' + ys + ' ' + m + ' ' + ms;
  }

  function fmtAxisMoney(amount) {
    const lang = currentLang();
    const sign = amount < 0 ? '−' : '';
    const abs = Math.abs(amount);
    if (lang === 'zh-TW') {
      if (abs >= 1e6) return sign + (abs / 1e4).toFixed(0) + '萬';
      if (abs >= 1e4) return sign + (abs / 1e4).toFixed(abs % 1e4 === 0 ? 0 : 1) + '萬';
      return sign + Math.round(abs).toLocaleString('en-US');
    }
    if (abs >= 1e6) return sign + (abs / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return sign + Math.round(abs / 1e3) + 'k';
    return sign + Math.round(abs);
  }

  function hideToast() {
    const toast = el('toast');
    if (!toast) return;
    clearTimeout(toastTimer);
    try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
    toast.hidden = true;
    toast.replaceChildren();
  }

  function showToast(msg, opts = {}) {
    const toast = el('toast');
    if (!toast) return;
    clearTimeout(toastTimer);
    toast.replaceChildren();
    const span = document.createElement('span');
    span.textContent = msg;
    toast.append(span);
    if (opts.actionLabel && typeof opts.onAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-undo';
      btn.textContent = opts.actionLabel;
      btn.onclick = () => {
        hideToast();
        opts.onAction();
      };
      toast.append(btn);
    }
    toast.hidden = false;
    try {
      if (typeof toast.showPopover === 'function') {
        if (!toast.matches(':popover-open')) toast.showPopover();
      }
    } catch {}
    const duration = opts.duration || 2200;
    toastTimer = setTimeout(hideToast, duration);
  }

  function applyTranslations() {
    const code = currentLang();
    const dict = messages[code];
    document.documentElement.lang = code;
    document.documentElement.dir = 'ltr';
    document.title = dict.appTitle;
    el('version').textContent = RELEASE;
    languageSelect.options[0].textContent = dict.auto;
    languageSelect.value = choice || 'auto';
    for (const id of ['language', 'help', 'close']) {
      el(id).setAttribute('aria-label', dict[id]);
    }
    const moreLink = el('moreAppsLink');
    if (moreLink) moreLink.setAttribute('aria-label', dict.moreAppsAria);

    for (const node of document.querySelectorAll('[data-text]')) {
      const key = node.dataset.text;
      if (dict[key]) node.textContent = dict[key];
    }
    for (const node of document.querySelectorAll('[data-rich]')) {
      const key = node.dataset.rich;
      if (dict[key]) renderRich(node, dict[key]);
    }
    syncInputsFromState();
    recalculateAndRender();
  }

  function syncInputsFromState() {
    const isWan = state.unit === 'wan';
    el('unitWan').classList.toggle('active', isWan);
    el('unitFull').classList.toggle('active', !isWan);

    const pInput = el('principalInput');
    if (isWan) {
      pInput.min = '10'; pInput.max = '20000'; pInput.step = '50';
      pInput.value = String(Math.round((state.principal / 10000) * 100) / 100);
    } else {
      pInput.min = '100000'; pInput.max = '200000000'; pInput.step = '100000';
      pInput.value = String(state.principal);
    }
    el('principalRange').value = String(Math.min(40000000, Math.max(1000000, state.principal)));
    el('principalHint').textContent = isWan
      ? fmtMoney(state.principal)
      : (currentLang() === 'zh-TW' ? (state.principal / 10000).toLocaleString('en-US', { maximumFractionDigits: 1 }) + ' 萬' : fmtMoney(state.principal, true));
    el('principalUnit').textContent = isWan ? t('unitSuffixWan') : t('unitSuffixFull');

    el('rateInput').value = state.rate.toFixed(2);
    el('rateRange').value = String(Math.min(6, state.rate));

    el('yearsInput').value = String(state.years);
    for (const btn of document.querySelectorAll('[data-years]')) {
      btn.classList.toggle('active', Number(btn.dataset.years) === state.years);
    }

    el('methodEqualPayment').classList.toggle('active', state.method === 'equal_payment');
    el('methodEqualPrincipal').classList.toggle('active', state.method === 'equal_principal');

    el('graceReadout').textContent = state.graceYears === 0 ? t('graceNone') : state.graceYears + ' ' + t('yrShort');
    for (const btn of document.querySelectorAll('[data-grace]')) {
      const g = Number(btn.dataset.grace);
      btn.disabled = g >= state.years;
      btn.classList.toggle('active', g === state.graceYears);
    }

    el('extraMonthlyInput').value = String(state.extraMonthly);
    el('extraMonthlyRange').value = String(Math.min(80000, state.extraMonthly));
    el('extraMonthlyHint').textContent = fmtMoney(state.extraMonthly);
    el('extraMonthlyUnit').textContent = t('unitSuffixMonthly');

    const lsInput = el('lumpSumInput');
    if (isWan) {
      lsInput.max = '20000'; lsInput.step = '10';
      lsInput.value = String(Math.round((state.lumpSum / 10000) * 100) / 100);
    } else {
      lsInput.max = '200000000'; lsInput.step = '50000';
      lsInput.value = String(state.lumpSum);
    }
    el('lumpSumHint').textContent = fmtMoney(state.lumpSum);
    el('lumpSumUnit').textContent = isWan ? t('unitSuffixWan') : t('unitSuffixFull');
    el('lumpYearInput').max = String(state.years);
    el('lumpYearInput').value = String(state.lumpYear);

    el('afterGraceCheck').checked = state.afterGrace;

    el('etfReturnInput').value = state.etfReturn.toFixed(1);
    el('etfReturnRange').value = String(Math.min(12, state.etfReturn));

    // Active preset match
    for (const btn of document.querySelectorAll('[data-preset]')) {
      const preset = PRESETS.find(p => p.id === btn.dataset.preset);
      const match = preset &&
        preset.principal === state.principal &&
        preset.rate === state.rate &&
        preset.years === state.years &&
        preset.method === state.method &&
        preset.graceYears === state.graceYears &&
        preset.extraMonthly === state.extraMonthly &&
        preset.lumpSum === state.lumpSum &&
        preset.afterGrace === state.afterGrace &&
        preset.etfReturn === state.etfReturn;
      btn.classList.toggle('active', Boolean(match));
    }

    // Active chart tab
    for (const tabBtn of document.querySelectorAll('[data-tab]')) {
      const active = tabBtn.dataset.tab === activeTab;
      tabBtn.classList.toggle('active', active);
      tabBtn.setAttribute('aria-selected', String(active));
    }

    el('schedYearly').classList.toggle('active', scheduleMode === 'yearly');
    el('schedMonthly').classList.toggle('active', scheduleMode === 'monthly');
  }

  function renderKpis(result) {
    const s = result.summary;
    const hasGrace = s.graceMonths > 0;
    el('kpiGraceTitle').textContent = hasGrace ? t('kpiGraceLabel') : t('kpiNoGraceLabel');
    el('kpiPostGrace').textContent = fmtMoney(s.postGraceMonthlyPayment);

    const badge = el('kpiGraceBadge');
    if (hasGrace) {
      el('kpiGraceSub').textContent = t('kpiGraceFrom', { amt: fmtMoney(s.graceMonthlyPayment) });
      badge.textContent = t('kpiGraceJump', { pct: Math.round(s.graceJumpPercent) });
      badge.hidden = false;
    } else if (state.method === 'equal_principal') {
      el('kpiGraceSub').textContent = t('kpiEqualPrincipalNote', { amt: fmtMoney(s.lastMonthBasePayment) });
      badge.hidden = true;
    } else {
      el('kpiGraceSub').textContent = t('kpiEqualPaymentNote', { years: state.years });
      badge.hidden = true;
    }

    el('kpiInterestSaved').textContent = fmtMoney(s.interestSaved, true);
    el('kpiInterestBase').textContent = t('kpiInterestBase', { amt: fmtMoney(s.baseTotalInterest, true) });

    if (s.monthsSaved > 0) {
      el('kpiTermShortened').textContent = fmtDuration(s.monthsSaved);
      el('kpiPayoffSub').textContent = t('kpiPayoffAt', { dur: fmtDuration(s.prepayPayoffMonth) });
    } else {
      el('kpiTermShortened').textContent = '0 ' + t('moShort');
      el('kpiPayoffSub').textContent = t('kpiNoShorten');
    }

    const winCard = el('kpiWinnerCard');
    const winTag = el('kpiWinnerTag');
    const winLead = el('kpiWinnerLead');
    winCard.classList.remove('win-etf', 'win-prepay');
    winTag.classList.remove('badge-etf', 'badge-sage');
    winLead.classList.remove('val-etf', 'val-sage');

    if (s.winner === 'etf') {
      winCard.classList.add('win-etf');
      winTag.classList.add('badge-etf');
      winTag.textContent = t('kpiWinnerEtf');
      winLead.classList.add('val-etf');
      winLead.textContent = '+' + fmtMoney(s.finalDelta, true);
    } else if (s.winner === 'prepay') {
      winCard.classList.add('win-prepay');
      winTag.classList.add('badge-sage');
      winTag.textContent = t('kpiWinnerPrepay');
      winLead.classList.add('val-sage');
      winLead.textContent = '+' + fmtMoney(Math.abs(s.finalDelta), true);
    } else {
      winTag.classList.add('badge-sage');
      winTag.textContent = t('kpiWinnerTie');
      winLead.textContent = fmtMoney(0);
    }
    el('kpiBreakEven').textContent = t('kpiBreakEven', { rate: s.breakEvenEtfAnnual.toFixed(2) });
  }

  function renderMobileStrip(result) {
    const s = result.summary;
    const payEl = el('mobileStripPay');
    const winEl = el('mobileStripWinner');
    if (!payEl || !winEl) return;

    payEl.textContent = s.graceMonths > 0
      ? t('mobilePayGrace', { amt: fmtMoney(s.postGraceMonthlyPayment), pct: Math.round(s.graceJumpPercent) })
      : t('mobilePayNormal', { amt: fmtMoney(s.postGraceMonthlyPayment) });

    winEl.classList.toggle('win-prepay', s.winner === 'prepay');
    if (s.winner === 'etf') {
      winEl.textContent = t('mobileLeadEtf', { amt: fmtMoney(s.finalDelta, true) });
    } else if (s.winner === 'prepay') {
      winEl.textContent = t('mobileLeadPrepay', { amt: fmtMoney(Math.abs(s.finalDelta), true) });
    } else {
      winEl.textContent = t('mobileLeadTie');
    }
  }

  function renderShock(result) {
    const s = result.summary;
    const body = el('shockBody');
    const stress = el('shockStress');
    body.replaceChildren();
    stress.replaceChildren();

    const makeBarRow = (label, total, intAmt, priAmt, maxVal) => {
      const row = document.createElement('div');
      row.className = 'shock-row';
      const meta = document.createElement('div');
      meta.className = 'shock-row-meta';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const val = document.createElement('strong');
      val.dir = 'ltr';
      val.textContent = fmtMoney(total) + ' / ' + t('moShort');
      meta.append(lbl, val);

      const track = document.createElement('div');
      track.className = 'shock-track';
      const intSeg = document.createElement('div');
      intSeg.className = 'shock-seg shock-seg-int';
      intSeg.style.width = (maxVal > 0 ? (intAmt / maxVal) * 100 : 0).toFixed(2) + '%';
      const priSeg = document.createElement('div');
      priSeg.className = 'shock-seg shock-seg-pri';
      priSeg.style.width = (maxVal > 0 ? (priAmt / maxVal) * 100 : 0).toFixed(2) + '%';
      track.append(intSeg, priSeg);
      row.append(meta, track);
      return row;
    };

    const maxBar = Math.max(1, s.postGraceMonthlyPayment);
    if (s.graceMonths > 0) {
      body.append(
        makeBarRow(
          t('shockDuring', { g: state.graceYears }),
          s.graceMonthlyPayment,
          s.graceMonthlyPayment,
          0,
          maxBar
        ),
        makeBarRow(
          t('shockAfter', { start: state.graceYears + 1 }),
          s.postGraceMonthlyPayment,
          s.postGraceInterest,
          s.postGracePrincipal,
          maxBar
        )
      );
      const jump = document.createElement('div');
      jump.className = 'shock-jump-note';
      jump.textContent = t('shockJumpLine', {
        amt: fmtMoney(s.graceJumpAmount),
        pct: s.graceJumpPercent.toFixed(1)
      });
      body.append(jump);
    } else {
      const note = document.createElement('div');
      note.className = 'panel-sub';
      note.textContent = t('shockNoGrace');
      body.append(
        note,
        makeBarRow(
          t('kpiNoGraceLabel'),
          s.postGraceMonthlyPayment,
          s.postGraceInterest,
          s.postGracePrincipal,
          maxBar
        )
      );
    }

    const stressLead = document.createElement('span');
    stressLead.textContent = t('shockStressTitle');
    stress.append(stressLead);
    for (const [bump, obj] of [['0.5', s.stressHalf], ['1.0', s.stressOne]]) {
      const item = document.createElement('span');
      const strong = document.createElement('strong');
      strong.dir = 'ltr';
      strong.textContent = t('shockStressItem', {
        bump,
        rate: obj.rate.toFixed(2),
        amt: fmtMoney(obj.peakMonthly),
        delta: '+' + fmtMoney(Math.max(0, obj.deltaVsBase))
      });
      item.append(strong);
      stress.append(item);
    }
  }

  function svgEl(tag, attrs = {}) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  }

  function updateChartReadout(yearIdx) {
    const bar = el('chartReadout');
    bar.replaceChildren();
    if (!lastResult) return;
    const rows = lastResult.yearly;
    const pt = rows[Math.max(0, Math.min(rows.length - 1, yearIdx ?? (rows.length - 1)))];
    if (!pt) return;

    const addItem = (label, value, cls) => {
      const span = document.createElement('span');
      if (label) span.append(document.createTextNode(label + ' '));
      const strong = document.createElement('strong');
      strong.dir = 'ltr';
      if (cls) strong.className = cls;
      strong.textContent = value;
      span.append(strong);
      bar.append(span);
    };

    const yLabel = currentLang() === 'zh-TW' ? '第 ' + pt.year + ' 年' : 'Yr ' + pt.year;
    addItem('', yLabel);
    if (activeTab === 'net') {
      addItem(t('legendPrepay'), fmtMoney(pt.prepayNetAsset, true), 'val-sage');
      addItem(t('legendEtf'), fmtMoney(pt.investNetAsset, true), 'val-etf');
      const sign = pt.netDelta >= 0 ? '+' : '';
      addItem('Δ', sign + fmtMoney(pt.netDelta, true), pt.netDelta >= 0 ? 'val-etf' : 'val-sage');
    } else if (activeTab === 'bal') {
      addItem(t('legendBaseBal'), fmtMoney(pt.baseBalance, true));
      addItem(t('legendPrepayBal'), fmtMoney(pt.prepayBalance, true), 'val-sage');
      addItem(t('legendEtfVal'), fmtMoney(pt.investEtf, true), 'val-etf');
    } else {
      addItem(t('legendPrincipal'), fmtMoney(pt.basePrincipal, true), 'val-sage');
      addItem(t('legendInterest'), fmtMoney(pt.baseInterest, true), 'val-warn');
      addItem(t('colBasePayYear'), fmtMoney(pt.basePayment, true));
    }
  }

  function updateChartHover(yr) {
    if (!chartHover) return;
    const { rows, maxYear, padL, plotW, xOf, yOf, mode, line, dotA, dotB } = chartHover;
    if (mode === 'bar') {
      if (yr !== null && yr >= 1 && yr <= maxYear) {
        const cx = padL + ((yr - 0.5) / maxYear) * plotW;
        line.setAttribute('x1', String(cx));
        line.setAttribute('x2', String(cx));
        line.removeAttribute('visibility');
      } else {
        line.setAttribute('visibility', 'hidden');
      }
      return;
    }
    const activeYr = yr !== null ? yr : rows.length - 1;
    const pt = rows[Math.max(0, Math.min(rows.length - 1, activeYr))];
    if (!pt) return;
    const hx = xOf(pt.year);
    line.setAttribute('x1', String(hx));
    line.setAttribute('x2', String(hx));
    if (mode === 'net') {
      dotA.setAttribute('cx', String(hx));
      dotA.setAttribute('cy', String(yOf(pt.prepayNetAsset)));
      dotB.setAttribute('cx', String(hx));
      dotB.setAttribute('cy', String(yOf(pt.investNetAsset)));
    } else {
      dotA.setAttribute('cx', String(hx));
      dotA.setAttribute('cy', String(yOf(pt.prepayBalance)));
      dotB.setAttribute('cx', String(hx));
      dotB.setAttribute('cy', String(yOf(pt.investEtf)));
    }
  }

  function renderChart(result) {
    const svg = el('mainChart');
    svg.replaceChildren();
    chartHover = null;

    const legend = el('chartLegend');
    legend.replaceChildren();
    const addLeg = (cls, text) => {
      const item = document.createElement('span');
      item.className = 'leg-item';
      const dot = document.createElement('i');
      dot.className = 'dot ' + cls;
      item.append(dot, document.createTextNode(text));
      legend.append(item);
    };

    if (activeTab === 'net') {
      el('chartSubNote').textContent = t('chartNetNote');
      addLeg('dot-pri', t('legendPrepay'));
      addLeg('dot-etf', t('legendEtf'));
      if (result.summary.crossoverYear !== null) {
        const pill = document.createElement('span');
        pill.className = 'chart-pill-note';
        pill.textContent = t('chartCrossover', { y: result.summary.crossoverYear });
        legend.append(pill);
      }
    } else if (activeTab === 'bal') {
      el('chartSubNote').textContent = t('chartBalNote');
      addLeg('dot-base', t('legendBaseBal'));
      addLeg('dot-pri', t('legendPrepayBal'));
      addLeg('dot-etf', t('legendEtfVal'));
    } else {
      el('chartSubNote').textContent = t('chartBarNote');
      addLeg('dot-pri', t('legendPrincipal'));
      addLeg('dot-int', t('legendInterest'));
    }

    const W = 760, H = 320;
    const padL = 64, padR = 20, padT = 22, padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const rows = result.yearly;
    const maxYear = Math.max(1, state.years);
    const xOf = yr => padL + (yr / maxYear) * plotW;

    // Grace period background shading
    if (state.graceYears > 0) {
      const gx = xOf(state.graceYears);
      svg.append(svgEl('rect', {
        x: padL, y: padT, width: Math.max(0, gx - padL), height: plotH,
        fill: '#a44f34', 'fill-opacity': '0.07'
      }));
      const graceTxt = svgEl('text', {
        x: padL + (gx - padL) / 2, y: padT + 14,
        'text-anchor': 'middle', class: 'chart-axis-text', fill: '#a44f34'
      });
      graceTxt.textContent = t('chartGraceZone');
      svg.append(graceTxt);
    }

    // Nice rounded Y ticks
    let rawMin = 0, rawMax = 1;
    if (activeTab === 'net') {
      const vals = rows.flatMap(r => [r.prepayNetAsset, r.investNetAsset, 0]);
      rawMin = Math.min(...vals);
      rawMax = Math.max(...vals);
    } else if (activeTab === 'bal') {
      const vals = rows.flatMap(r => [r.baseBalance, r.prepayBalance, r.investEtf]);
      rawMin = 0;
      rawMax = Math.max(100000, ...vals);
    } else {
      const bars = rows.filter(r => r.year > 0);
      rawMin = 0;
      rawMax = Math.max(10000, ...bars.map(r => r.basePayment));
    }
    const rawSpan = Math.max(10000, rawMax - rawMin);
    const mag = Math.pow(10, Math.floor(Math.log10(rawSpan / 4)));
    const norm = (rawSpan / 4) / mag;
    const niceMult = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
    const niceStep = niceMult * mag;
    const minY = rawMin < 0 ? Math.floor(rawMin / niceStep) * niceStep : 0;
    const maxY = Math.ceil(rawMax / niceStep) * niceStep;
    const yOf = v => padT + plotH - ((v - minY) / Math.max(1, maxY - minY)) * plotH;

    for (let v = minY; v <= maxY + niceStep * 0.01; v += niceStep) {
      const val = Math.abs(v) < 1e-6 ? 0 : v;
      const y = yOf(val);
      svg.append(svgEl('line', { x1: padL, y1: y, x2: W - padR, y2: y, class: val === 0 ? 'chart-zero-line' : 'chart-grid-line' }));
      const label = svgEl('text', {
        x: padL - 8, y: y + 4, 'text-anchor': 'end', class: 'chart-axis-text'
      });
      label.textContent = fmtAxisMoney(val);
      svg.append(label);
    }

    // X ticks
    const step = maxYear <= 10 ? 2 : (maxYear <= 25 ? 5 : (maxYear <= 40 ? 5 : 10));
    for (let yr = 0; yr <= maxYear; yr += step) {
      const x = xOf(yr);
      const tNode = svgEl('text', { x, y: H - 10, 'text-anchor': 'middle', class: 'chart-axis-text' });
      tNode.textContent = String(yr);
      svg.append(tNode);
    }
    if (maxYear % step !== 0) {
      const last = svgEl('text', { x: xOf(maxYear), y: H - 10, 'text-anchor': 'middle', class: 'chart-axis-text' });
      last.textContent = String(maxYear);
      svg.append(last);
    }

    if (activeTab === 'bar') {
      const bars = rows.filter(r => r.year > 0);
      const barW = Math.max(3, (plotW / maxYear) * 0.72);
      for (const r of bars) {
        const cx = padL + ((r.year - 0.5) / maxYear) * plotW;
        const x = cx - barW / 2;
        const intH = Math.max(0, yOf(0) - yOf(r.baseInterest));
        const priH = Math.max(0, yOf(0) - yOf(r.basePrincipal));
        svg.append(svgEl('rect', {
          x, y: yOf(r.basePrincipal), width: barW, height: priH,
          fill: '#2f5d49', rx: 1
        }));
        svg.append(svgEl('rect', {
          x, y: yOf(r.basePrincipal) - intH, width: barW, height: intH,
          fill: '#a44f34', 'fill-opacity': '0.84', rx: 1
        }));
      }
      const hoverLine = svgEl('line', {
        x1: padL, y1: padT, x2: padL, y2: padT + plotH,
        stroke: '#243028', 'stroke-width': 1.2, 'stroke-dasharray': '3 3',
        visibility: 'hidden'
      });
      svg.append(hoverLine);
      chartHover = { rows, maxYear, padL, plotW, xOf, yOf, mode: 'bar', line: hoverLine, dotA: null, dotB: null };
    } else {
      const linePath = getter => rows.map((r, i) => (i === 0 ? 'M' : 'L') + xOf(r.year).toFixed(1) + ',' + yOf(getter(r)).toFixed(1)).join(' ');

      if (activeTab === 'net') {
        // Subtle shaded area between ETF and Prepay curves
        const upper = rows.map(r => xOf(r.year).toFixed(1) + ',' + yOf(r.investNetAsset).toFixed(1)).join(' L ');
        const lower = [...rows].reverse().map(r => xOf(r.year).toFixed(1) + ',' + yOf(r.prepayNetAsset).toFixed(1)).join(' L ');
        const winColor = result.summary.winner === 'etf' ? '#2e5d88' : '#2f5d49';
        svg.append(svgEl('path', {
          d: 'M ' + upper + ' L ' + lower + ' Z',
          fill: winColor, 'fill-opacity': '0.10'
        }));
        svg.append(svgEl('path', {
          d: linePath(r => r.prepayNetAsset),
          fill: 'none', stroke: '#2f5d49', 'stroke-width': 2.6, 'stroke-linejoin': 'round'
        }));
        svg.append(svgEl('path', {
          d: linePath(r => r.investNetAsset),
          fill: 'none', stroke: '#2e5d88', 'stroke-width': 2.6, 'stroke-linejoin': 'round'
        }));
      } else {
        svg.append(svgEl('path', {
          d: linePath(r => r.baseBalance),
          fill: 'none', stroke: '#8f9690', 'stroke-width': 2, 'stroke-dasharray': '5 4'
        }));
        svg.append(svgEl('path', {
          d: linePath(r => r.prepayBalance),
          fill: 'none', stroke: '#2f5d49', 'stroke-width': 2.5, 'stroke-linejoin': 'round'
        }));
        svg.append(svgEl('path', {
          d: linePath(r => r.investEtf),
          fill: 'none', stroke: '#2e5d88', 'stroke-width': 2.6, 'stroke-linejoin': 'round'
        }));
      }

      const hoverLine = svgEl('line', {
        x1: padL, y1: padT, x2: padL, y2: padT + plotH,
        stroke: '#243028', 'stroke-width': 1, 'stroke-dasharray': '3 3', 'stroke-opacity': '0.55'
      });
      const dotA = svgEl('circle', {
        cx: padL, cy: padT, r: activeTab === 'net' ? 4.5 : 4,
        fill: '#2f5d49', stroke: '#fff', 'stroke-width': 1.5
      });
      const dotB = svgEl('circle', {
        cx: padL, cy: padT, r: 4.5,
        fill: '#2e5d88', stroke: '#fff', 'stroke-width': 1.5
      });
      svg.append(hoverLine, dotA, dotB);
      chartHover = { rows, maxYear, padL, plotW, xOf, yOf, mode: activeTab, line: hoverLine, dotA, dotB };
    }

    updateChartHover(hoveredYear);

    // Transparent hover capture rect
    const overlay = svgEl('rect', {
      x: padL, y: padT, width: plotW, height: plotH,
      fill: 'transparent', style: 'cursor: crosshair'
    });
    const pickYear = clientX => {
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      const relX = ((clientX - rect.left) / rect.width) * W;
      const frac = Math.max(0, Math.min(1, (relX - padL) / plotW));
      const yr = activeTab === 'bar'
        ? Math.max(1, Math.min(maxYear, Math.ceil(frac * maxYear)))
        : Math.round(frac * maxYear);
      if (yr !== hoveredYear) {
        hoveredYear = yr;
        updateChartReadout(yr);
        updateChartHover(yr);
      }
    };
    overlay.addEventListener('pointermove', e => pickYear(e.clientX));
    overlay.addEventListener('pointerdown', e => pickYear(e.clientX));
    svg.append(overlay);

    updateChartReadout(hoveredYear);
  }

  function renderTable(result) {
    const thead = el('scheduleHead');
    const tbody = el('scheduleBody');
    thead.replaceChildren();
    tbody.replaceChildren();

    const periodLabel = scheduleMode === 'monthly' ? t('colMonth') : t('colYear');
    const basePayLabel = scheduleMode === 'monthly' ? t('colBasePayMonth') : t('colBasePayYear');
    const headers = [
      periodLabel, basePayLabel, t('colPrincipal'), t('colInterest'),
      t('colBaseBal'), t('colPrepayBal'), t('colPrepayEtf'), t('colEtfVal'),
      t('colPrepayNet'), t('colEtfNet'), t('colDelta')
    ];
    const hRow = document.createElement('tr');
    for (const h of headers) {
      const th = document.createElement('th');
      th.textContent = h;
      hRow.append(th);
    }
    thead.append(hRow);

    const rows = scheduleMode === 'monthly' ? result.monthly : result.yearly.filter(r => r.year > 0);
    const payoffYear = Math.ceil(result.summary.prepayPayoffMonth / 12);
    const frag = document.createDocumentFragment();

    for (const r of rows) {
      const tr = document.createElement('tr');
      if (r.isGrace) tr.className = 'row-grace';

      const tdP = document.createElement('td');
      const pNum = scheduleMode === 'monthly' ? r.month : r.year;
      tdP.textContent = scheduleMode === 'monthly'
        ? (r.year + t('yrShort') + ' M' + r.monthInYear)
        : (currentLang() === 'zh-TW' ? '第 ' + pNum + ' 年' : 'Yr ' + pNum);
      if (r.isGrace) {
        const tag = document.createElement('span');
        tag.className = 'row-tag';
        tag.textContent = t('graceTag');
        tdP.append(tag);
      } else if (
        result.summary.monthsSaved > 0 &&
        ((scheduleMode === 'monthly' && r.month === result.summary.prepayPayoffMonth) ||
         (scheduleMode === 'yearly' && r.year === payoffYear))
      ) {
        const tag = document.createElement('span');
        tag.className = 'row-tag row-tag-done';
        tag.textContent = t('paidOffTag');
        tdP.append(tag);
      }
      tr.append(tdP);

      const vals = [
        Math.round(r.basePayment).toLocaleString('en-US'),
        Math.round(r.basePrincipal).toLocaleString('en-US'),
        Math.round(r.baseInterest).toLocaleString('en-US'),
        Math.round(r.baseBalance).toLocaleString('en-US'),
        Math.round(r.prepayBalance).toLocaleString('en-US'),
        Math.round(r.prepayEtf).toLocaleString('en-US'),
        Math.round(r.investEtf).toLocaleString('en-US'),
        Math.round(r.prepayNetAsset).toLocaleString('en-US'),
        Math.round(r.investNetAsset).toLocaleString('en-US')
      ];
      for (const v of vals) {
        const td = document.createElement('td');
        td.textContent = v;
        tr.append(td);
      }
      const tdD = document.createElement('td');
      const d = Math.round(r.netDelta);
      tdD.className = d > 0 ? 'delta-pos' : (d < 0 ? 'delta-neg' : '');
      tdD.textContent = (d > 0 ? '+' : '') + d.toLocaleString('en-US');
      tr.append(tdD);
      frag.append(tr);
    }
    tbody.append(frag);
  }

  function recalculateAndRender() {
    lastResult = simulate(state);
    renderKpis(lastResult);
    renderMobileStrip(lastResult);
    renderShock(lastResult);
    renderChart(lastResult);
    renderTable(lastResult);
  }

  function updateState(patch, shouldSyncInputs = true) {
    state = normalizeParams({ ...state, ...patch });
    hoveredYear = null;
    saveState();
    if (shouldSyncInputs) syncInputsFromState();
    recalculateAndRender();
  }

  // Event bindings
  languageSelect.onchange = () => {
    choice = matchLanguage(languageSelect.value);
    try {
      if (choice) localStorage.setItem(langKey, choice);
      else localStorage.removeItem(langKey);
    } catch {}
    if (location.protocol !== 'file:') {
      const url = new URL(location.href);
      url.searchParams.delete('lang');
      history.replaceState(null, '', url);
    }
    applyTranslations();
  };
  window.addEventListener('languagechange', () => { if (!choice) applyTranslations(); });

  el('presetGrid').onclick = e => {
    const btn = e.target.closest('[data-preset]');
    if (!btn) return;
    const preset = PRESETS.find(p => p.id === btn.dataset.preset);
    if (preset) updateState({ ...preset });
  };

  el('unitWan').onclick = () => updateState({ unit: 'wan' });
  el('unitFull').onclick = () => updateState({ unit: 'full' });

  el('principalInput').oninput = e => {
    const raw = Number(e.target.value);
    if (!Number.isFinite(raw)) return;
    const principal = state.unit === 'wan' ? raw * 10000 : raw;
    updateState({ principal }, false);
    el('principalRange').value = String(Math.min(40000000, Math.max(1000000, state.principal)));
    el('principalHint').textContent = state.unit === 'wan'
      ? fmtMoney(state.principal)
      : fmtMoney(state.principal, true);
  };
  el('principalRange').oninput = e => updateState({ principal: Number(e.target.value) });

  el('rateInput').oninput = e => {
    const v = Number(e.target.value);
    if (Number.isFinite(v)) {
      updateState({ rate: v }, false);
      el('rateRange').value = String(Math.min(6, state.rate));
    }
  };
  el('rateRange').oninput = e => updateState({ rate: Number(e.target.value) });

  el('yearsInput').oninput = e => {
    const v = Number(e.target.value);
    if (Number.isFinite(v) && v >= 1) updateState({ years: v });
  };
  for (const btn of document.querySelectorAll('[data-years]')) {
    btn.onclick = () => updateState({ years: Number(btn.dataset.years) });
  }

  el('methodEqualPayment').onclick = () => updateState({ method: 'equal_payment' });
  el('methodEqualPrincipal').onclick = () => updateState({ method: 'equal_principal' });

  el('gracePills').onclick = e => {
    const btn = e.target.closest('[data-grace]');
    if (!btn || btn.disabled) return;
    updateState({ graceYears: Number(btn.dataset.grace) });
  };

  el('extraMonthlyInput').oninput = e => {
    const v = Number(e.target.value);
    if (Number.isFinite(v)) {
      updateState({ extraMonthly: v }, false);
      el('extraMonthlyRange').value = String(Math.min(80000, state.extraMonthly));
      el('extraMonthlyHint').textContent = fmtMoney(state.extraMonthly);
    }
  };
  el('extraMonthlyRange').oninput = e => updateState({ extraMonthly: Number(e.target.value) });

  el('lumpSumInput').oninput = e => {
    const raw = Number(e.target.value);
    if (!Number.isFinite(raw)) return;
    const lumpSum = state.unit === 'wan' ? raw * 10000 : raw;
    updateState({ lumpSum }, false);
    el('lumpSumHint').textContent = fmtMoney(state.lumpSum);
  };
  el('lumpYearInput').oninput = e => {
    const v = Number(e.target.value);
    if (Number.isFinite(v)) updateState({ lumpYear: v }, false);
  };
  el('afterGraceCheck').onchange = e => updateState({ afterGrace: e.target.checked });

  el('etfReturnInput').oninput = e => {
    const v = Number(e.target.value);
    if (Number.isFinite(v)) {
      updateState({ etfReturn: v }, false);
      el('etfReturnRange').value = String(Math.min(12, state.etfReturn));
    }
  };
  el('etfReturnRange').oninput = e => updateState({ etfReturn: Number(e.target.value) });

  el('mobileStrip').onclick = () => {
    const results = document.querySelector('.results-col');
    if (results) results.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  el('resetBtn').onclick = () => {
    const prevState = { ...state };
    const prevTab = activeTab;
    hoveredYear = null;
    updateState({ ...DEFAULTS });
    showToast(t('resetDone'), {
      actionLabel: t('undo'),
      duration: 5000,
      onAction: () => {
        activeTab = prevTab;
        updateState(prevState);
        showToast(t('undoDone'));
      }
    });
  };

  for (const tabBtn of document.querySelectorAll('[data-tab]')) {
    tabBtn.onclick = () => {
      activeTab = tabBtn.dataset.tab;
      hoveredYear = null;
      saveState();
      syncInputsFromState();
      renderChart(lastResult);
    };
  }

  el('schedYearly').onclick = () => {
    scheduleMode = 'yearly';
    syncInputsFromState();
    renderTable(lastResult);
  };
  el('schedMonthly').onclick = () => {
    scheduleMode = 'monthly';
    syncInputsFromState();
    renderTable(lastResult);
  };

  el('exportCsvBtn').onclick = () => {
    if (!lastResult) return;
    const headers = [
      scheduleMode === 'monthly' ? t('colMonth') : t('colYear'),
      scheduleMode === 'monthly' ? t('colBasePayMonth') : t('colBasePayYear'),
      t('colPrincipal'), t('colInterest'), t('colBaseBal'),
      t('colPrepayPay'), t('colPrepayInt'), t('colPrepayBal'), t('colPrepayEtf'),
      t('colEtfVal'), t('colPrepayNet'), t('colEtfNet'), t('colDelta')
    ];
    const csv = buildCsv(lastResult, headers, scheduleMode);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.setAttribute('href', url);
    a.setAttribute('download', t('csvFilename'));
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(t('csvExported'));
  };

  function buildShareText(shareUrl) {
    if (!lastResult) return shareUrl;
    const s = lastResult.summary;
    const verdict = s.winner === 'etf'
      ? t('mobileLeadEtf', { amt: fmtMoney(s.finalDelta, true) })
      : (s.winner === 'prepay'
        ? t('mobileLeadPrepay', { amt: fmtMoney(Math.abs(s.finalDelta), true) })
        : t('mobileLeadTie'));
    const vars = {
      title: t('appTitle'),
      principal: fmtMoney(state.principal, true),
      rate: state.rate.toFixed(2).replace(/\.?0+$/, ''),
      years: state.years,
      grace: state.graceYears,
      pay: fmtMoney(s.postGraceMonthlyPayment),
      pct: Math.round(s.graceJumpPercent),
      verdict
    };
    const line = s.graceMonths > 0 ? t('shareSummaryGrace', vars) : t('shareSummaryNoGrace', vars);
    return line + ' ' + shareUrl;
  }

  el('shareBtn').onclick = async () => {
    const base = (location.protocol === 'https:' || location.protocol === 'http:')
      ? location.origin + location.pathname
      : 'https://peterkuo.github.io/mortgage-lab/';
    const shareUrl = base + buildShareHash();
    const sharePayload = buildShareText(shareUrl);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(sharePayload);
        showToast(t('copied'));
        return;
      }
    } catch {}
    if (navigator.share) {
      try {
        await navigator.share({ title: t('appTitle'), text: sharePayload, url: shareUrl });
        return;
      } catch {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = sharePayload;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      showToast(ok ? t('copied') : t('copyFail'));
    } catch {
      showToast(t('copyFail'));
    }
  };

  // Help dialog & keyboard shortcut `?`
  const dialog = el('helpDialog');
  el('help').onclick = () => dialog.showModal();
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key === '?' && !dialog.open) {
      e.preventDefault();
      dialog.showModal();
    }
  });

  // Boot
  loadSaved();
  parseHash();
  applyTranslations();
  window.addEventListener('hashchange', () => {
    if (parseHash()) {
      saveState();
      syncInputsFromState();
      recalculateAndRender();
    }
  });
})();
