'use strict';

(() => {
  const DEFAULTS = Object.freeze({
    principal: 10000000,
    rate: 2.2,
    years: 30,
    method: 'equal_payment',
    graceYears: 3,
    extraMonthly: 10000,
    lumpSum: 300000,
    lumpYear: 3,
    afterGrace: false,
    etfReturn: 7.0,
    unit: 'wan'
  });

  const PRESETS = Object.freeze([
    {
      id: 'default',
      principal: 10000000,
      rate: 2.2,
      years: 30,
      method: 'equal_payment',
      graceYears: 3,
      extraMonthly: 10000,
      lumpSum: 300000,
      lumpYear: 3,
      afterGrace: false,
      etfReturn: 7.0
    },
    {
      id: 'firstHome40',
      principal: 10000000,
      rate: 2.15,
      years: 40,
      method: 'equal_payment',
      graceYears: 5,
      extraMonthly: 10000,
      lumpSum: 0,
      lumpYear: 5,
      afterGrace: true,
      etfReturn: 7.0
    },
    {
      id: 'upgrade15',
      principal: 15000000,
      rate: 2.4,
      years: 30,
      method: 'equal_payment',
      graceYears: 2,
      extraMonthly: 15000,
      lumpSum: 500000,
      lumpYear: 3,
      afterGrace: false,
      etfReturn: 7.0
    },
    {
      id: 'equalPrincipal',
      principal: 10000000,
      rate: 2.2,
      years: 20,
      method: 'equal_principal',
      graceYears: 0,
      extraMonthly: 10000,
      lumpSum: 0,
      lumpYear: 3,
      afterGrace: false,
      etfReturn: 6.5
    }
  ]);

  function clamp(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function normalizeParams(input = {}) {
    const years = Math.round(clamp(input.years, 1, 50, DEFAULTS.years));
    const principal = Math.round(clamp(input.principal, 100000, 200000000, DEFAULTS.principal));
    const rate = Math.round(clamp(input.rate, 0, 15, DEFAULTS.rate) * 1000) / 1000;
    const method = input.method === 'equal_principal' ? 'equal_principal' : 'equal_payment';
    const maxGrace = Math.min(5, Math.max(0, years - 1));
    const graceYears = Math.round(clamp(input.graceYears, 0, maxGrace, Math.min(DEFAULTS.graceYears, maxGrace)));
    const extraMonthly = Math.round(clamp(input.extraMonthly, 0, 5000000, DEFAULTS.extraMonthly));
    const lumpSum = Math.round(clamp(input.lumpSum, 0, principal, DEFAULTS.lumpSum));
    const lumpYear = Math.round(clamp(input.lumpYear, 1, years, Math.min(DEFAULTS.lumpYear, years)));
    const afterGrace = Boolean(input.afterGrace);
    const etfReturn = Math.round(clamp(input.etfReturn, 0, 20, DEFAULTS.etfReturn) * 1000) / 1000;
    const unit = input.unit === 'full' ? 'full' : 'wan';
    return {
      principal, rate, years, method, graceYears,
      extraMonthly, lumpSum, lumpYear, afterGrace, etfReturn, unit
    };
  }

  function monthlyAnnuity(principal, monthlyRate, months) {
    if (months <= 0) return 0;
    if (monthlyRate === 0) return principal / months;
    const factor = Math.pow(1 + monthlyRate, months);
    return principal * (monthlyRate * factor) / (factor - 1);
  }

  function paymentSummaryAtRate(params, rateOverride) {
    const p = normalizeParams({ ...params, rate: rateOverride });
    const r = p.rate / 100 / 12;
    const N = p.years * 12;
    const G = Math.min(p.graceYears * 12, N - 1);
    const R = N - G;
    const graceMonthly = G > 0 ? p.principal * r : 0;
    let peakPostGraceMonthly;
    if (p.method === 'equal_payment') {
      peakPostGraceMonthly = monthlyAnnuity(p.principal, r, R);
    } else {
      peakPostGraceMonthly = (p.principal / R) + p.principal * r;
    }
    return {
      rate: p.rate,
      graceMonthly,
      peakPostGraceMonthly,
      firstMonthPayment: G > 0 ? graceMonthly : peakPostGraceMonthly
    };
  }

  function simulate(rawInput = {}) {
    const params = normalizeParams(rawInput);
    const N = params.years * 12;
    const G = Math.min(params.graceYears * 12, N - 1);
    const R = N - G;
    const rLoan = params.rate / 100 / 12;
    const rEtf = Math.pow(1 + params.etfReturn / 100, 1 / 12) - 1;
    const breakEvenEtfAnnual = (Math.pow(1 + rLoan, 12) - 1) * 100;

    const basePostGracePayment = params.method === 'equal_payment'
      ? monthlyAnnuity(params.principal, rLoan, R)
      : 0;
    const basePostGracePrincipal = params.method === 'equal_principal'
      ? params.principal / R
      : 0;

    const lumpMonth = params.lumpSum > 0 ? Math.min(params.lumpYear * 12, N) : -1;

    let baseBalance = params.principal;
    let baseTotalInterest = 0;
    let baseTotalPayment = 0;

    let prepayBalance = params.principal;
    let prepayTotalInterest = 0;
    let prepayTotalLoanPaid = 0;
    let prepayEtf = 0;
    let prepayPayoffMonth = N;
    let prepayPaidOff = false;

    let investEtf = 0;
    let totalExtraContributed = 0;

    const monthly = [];
    const yearly = [];

    // Year 0 baseline point for clean curve origins
    yearly.push({
      year: 0,
      isGrace: false,
      basePayment: 0,
      basePrincipal: 0,
      baseInterest: 0,
      baseBalance: params.principal,
      prepayLoanPaid: 0,
      prepayPrincipal: 0,
      prepayInterest: 0,
      prepayBalance: params.principal,
      prepayEtf: 0,
      prepayNetAsset: -params.principal,
      investEtf: 0,
      investNetAsset: -params.principal,
      extraAdded: 0,
      netDelta: 0
    });

    let yAcc = null;
    let firstGracePayment = 0;
    let firstPostGracePayment = 0;
    let firstPostGraceInterest = 0;
    let firstPostGracePrincipal = 0;
    let crossoverYear = null;
    let prevSign = 0;

    for (let m = 1; m <= N; m++) {
      const year = Math.ceil(m / 12);
      const isGrace = m <= G;

      // Baseline loan step
      const baseInterest = baseBalance * rLoan;
      let basePrincipal = 0;
      if (!isGrace) {
        if (m === N) {
          basePrincipal = baseBalance;
        } else if (params.method === 'equal_payment') {
          basePrincipal = Math.min(baseBalance, Math.max(0, basePostGracePayment - baseInterest));
        } else {
          basePrincipal = Math.min(baseBalance, basePostGracePrincipal);
        }
      }
      const basePayment = baseInterest + basePrincipal;
      baseBalance = Math.max(0, baseBalance - basePrincipal);
      if (baseBalance < 0.005) baseBalance = 0;
      baseTotalInterest += baseInterest;
      baseTotalPayment += basePayment;

      if (m === 1 && isGrace) firstGracePayment = basePayment;
      if (m === G + 1) {
        firstPostGracePayment = basePayment;
        firstPostGraceInterest = baseInterest;
        firstPostGracePrincipal = basePrincipal;
      }

      // Common spare cash budget for apples-to-apples comparison
      const monthlyExtra = (params.afterGrace && isGrace) ? 0 : params.extraMonthly;
      const lumpExtra = m === lumpMonth ? params.lumpSum : 0;
      const extra = monthlyExtra + lumpExtra;
      totalExtraContributed += extra;
      const commonBudget = basePayment + extra;

      // Strategy A: Prepay mortgage (term-reduction), then invest freed-up cash into ETF
      let prepayInterest = 0;
      let prepayPrincipal = 0;
      let prepayLoanPaid = 0;

      if (prepayBalance > 0) {
        prepayInterest = prepayBalance * rLoan;
        let reqPrincipal = 0;
        if (!isGrace) {
          if (params.method === 'equal_payment') {
            reqPrincipal = Math.max(0, basePostGracePayment - prepayInterest);
          } else {
            reqPrincipal = basePostGracePrincipal;
          }
        }
        prepayPrincipal = Math.min(prepayBalance, reqPrincipal + extra);
        prepayLoanPaid = prepayInterest + prepayPrincipal;
        prepayBalance = Math.max(0, prepayBalance - prepayPrincipal);
        if (prepayBalance < 0.005) {
          prepayBalance = 0;
          if (!prepayPaidOff) {
            prepayPaidOff = true;
            prepayPayoffMonth = m;
          }
        }
        prepayTotalInterest += prepayInterest;
        prepayTotalLoanPaid += prepayLoanPaid;
      }

      const prepayOverflow = Math.max(0, commonBudget - prepayLoanPaid);
      prepayEtf = prepayEtf * (1 + rEtf) + prepayOverflow;
      const prepayNetAsset = prepayEtf - prepayBalance;

      // Strategy B: Keep baseline mortgage, invest exact same extra cash into ETF
      investEtf = investEtf * (1 + rEtf) + extra;
      const investNetAsset = investEtf - baseBalance;
      const netDelta = investNetAsset - prepayNetAsset; // >0 means Invest wins, <0 means Prepay wins

      monthly.push({
        month: m,
        year,
        monthInYear: ((m - 1) % 12) + 1,
        isGrace,
        basePayment,
        basePrincipal,
        baseInterest,
        baseBalance,
        prepayLoanPaid,
        prepayPrincipal,
        prepayInterest,
        prepayBalance,
        prepayEtf,
        prepayNetAsset,
        investEtf,
        investNetAsset,
        extraAdded: extra,
        netDelta
      });

      if (!yAcc) {
        yAcc = {
          year,
          isGrace,
          basePayment: 0,
          basePrincipal: 0,
          baseInterest: 0,
          baseBalance: 0,
          prepayLoanPaid: 0,
          prepayPrincipal: 0,
          prepayInterest: 0,
          prepayBalance: 0,
          prepayEtf: 0,
          prepayNetAsset: 0,
          investEtf: 0,
          investNetAsset: 0,
          extraAdded: 0,
          netDelta: 0
        };
      }
      yAcc.isGrace = yAcc.isGrace && isGrace;
      yAcc.basePayment += basePayment;
      yAcc.basePrincipal += basePrincipal;
      yAcc.baseInterest += baseInterest;
      yAcc.prepayLoanPaid += prepayLoanPaid;
      yAcc.prepayPrincipal += prepayPrincipal;
      yAcc.prepayInterest += prepayInterest;
      yAcc.extraAdded += extra;

      if (m % 12 === 0 || m === N) {
        yAcc.baseBalance = baseBalance;
        yAcc.prepayBalance = prepayBalance;
        yAcc.prepayEtf = prepayEtf;
        yAcc.prepayNetAsset = prepayNetAsset;
        yAcc.investEtf = investEtf;
        yAcc.investNetAsset = investNetAsset;
        yAcc.netDelta = netDelta;
        yearly.push(yAcc);

        const sign = Math.abs(netDelta) < 1 ? 0 : (netDelta > 0 ? 1 : -1);
        if (prevSign !== 0 && sign !== 0 && sign !== prevSign && crossoverYear === null) {
          crossoverYear = year;
        }
        if (sign !== 0) prevSign = sign;
        yAcc = null;
      }
    }

    const interestSaved = Math.max(0, baseTotalInterest - prepayTotalInterest);
    const monthsSaved = Math.max(0, N - prepayPayoffMonth);
    const finalInvestNet = investEtf;
    const finalPrepayNet = prepayEtf;
    const finalDelta = finalInvestNet - finalPrepayNet; // positive => ETF wins, negative => Prepay wins

    const graceJumpAmount = G > 0 ? Math.max(0, firstPostGracePayment - firstGracePayment) : 0;
    const graceJumpPercent = (G > 0 && firstGracePayment > 0)
      ? ((firstPostGracePayment - firstGracePayment) / firstGracePayment) * 100
      : 0;

    const stressHalf = paymentSummaryAtRate(params, params.rate + 0.5);
    const stressOne = paymentSummaryAtRate(params, params.rate + 1.0);

    return {
      params,
      monthly,
      yearly,
      summary: {
        totalMonths: N,
        graceMonths: G,
        graceMonthlyPayment: firstGracePayment,
        postGraceMonthlyPayment: firstPostGracePayment,
        postGraceInterest: firstPostGraceInterest,
        postGracePrincipal: firstPostGracePrincipal,
        graceJumpAmount,
        graceJumpPercent,
        baseTotalInterest,
        baseTotalPayment,
        prepayTotalInterest,
        prepayTotalLoanPaid,
        interestSaved,
        prepayPayoffMonth,
        monthsSaved,
        totalExtraContributed,
        finalInvestNet,
        finalPrepayNet,
        finalDelta,
        winner: Math.abs(finalDelta) < 1 ? 'tie' : (finalDelta > 0 ? 'etf' : 'prepay'),
        breakEvenEtfAnnual,
        crossoverYear,
        stressHalf: {
          rate: stressHalf.rate,
          peakMonthly: stressHalf.peakPostGraceMonthly,
          deltaVsBase: stressHalf.peakPostGraceMonthly - firstPostGracePayment
        },
        stressOne: {
          rate: stressOne.rate,
          peakMonthly: stressOne.peakPostGraceMonthly,
          deltaVsBase: stressOne.peakPostGraceMonthly - firstPostGracePayment
        },
        lastMonthBasePayment: monthly[N - 1]?.basePayment || 0
      }
    };
  }

  function csvCell(value) {
    const str = String(value);
    if (/[",\r\n]/.test(str)) return '"' + str.replaceAll('"', '""') + '"';
    return str;
  }

  function buildCsv(result, headers, mode = 'yearly') {
    const rows = mode === 'monthly' ? result.monthly : result.yearly.filter(r => r.year > 0);
    const lines = [headers.map(csvCell).join(',')];
    for (const r of rows) {
      const period = mode === 'monthly' ? r.month : r.year;
      lines.push([
        period,
        Math.round(r.basePayment),
        Math.round(r.basePrincipal),
        Math.round(r.baseInterest),
        Math.round(r.baseBalance),
        Math.round(r.prepayLoanPaid),
        Math.round(r.prepayInterest),
        Math.round(r.prepayBalance),
        Math.round(r.prepayEtf),
        Math.round(r.investEtf),
        Math.round(r.prepayNetAsset),
        Math.round(r.investNetAsset),
        Math.round(r.netDelta)
      ].map(csvCell).join(','));
    }
    // Prepend UTF-8 BOM so Microsoft Excel reads Traditional Chinese headers cleanly
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  const MortgageCalc = {
    DEFAULTS,
    PRESETS,
    normalizeParams,
    monthlyAnnuity,
    paymentSummaryAtRate,
    simulate,
    buildCsv
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MortgageCalc;
  } else {
    globalThis.MortgageCalc = MortgageCalc;
  }
})();
