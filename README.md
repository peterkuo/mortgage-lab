# Mortgage Lab

A clean, zero-ad mortgage calculator for phones, tablets, and desktops: **amortization schedules**, **grace-period payment shock**, and **early repayment vs ETF net worth showdown** with CSV export.

Live site: [https://peterkuo.github.io/mortgage-lab/](https://peterkuo.github.io/mortgage-lab/) · Public directory: [TaiOne Web Apps](https://peterkuo.github.io/webApps/)

## Features

- **Equal payment & equal principal** amortization schedules (yearly & monthly views).
- **Grace period shock (0–5 years)**: side-by-side interest/principal breakdown bar showing the exact payment jump when interest-only years end, plus automatic `+0.5%` and `+1.0%` rate-hike stress tests.
- **Early repayment vs ETF showdown**: term-reduction prepayments (monthly extra and/or one-time lump sum) compared against investing the exact same spare cash into an ETF. Once the loan is paid off early, freed-up loan payments compound in the same ETF for an apples-to-apples net worth comparison.
- **Interactive vector charts**: Net Worth dual curves (with crossover highlight), Balance vs ETF portfolio, and Annual Principal & Interest stacked bars.
- **Excel-friendly CSV export**: UTF-8 with BOM so spreadsheet apps open CJK headers cleanly.
- **Shareable deep links**: inputs are stored in the URL `#` fragment and never sent to any server.
- **Zero ads, zero tracking of inputs, 100% offline-capable**.

## Page views

On the official site, [GoatCounter](https://www.goatcounter.com/help/privacy) counts online page visits under the fixed path `/mortgage-lab/`. The request uses a fixed title and a random cache buster. It excludes URL parameters, fragments, loan inputs, and exports. Local previews, offline launches, and downloaded files skip counting.

## Updates and offline use

Browser tabs check for a new release each time you open or reload the page. An installed app keeps a separate copy. Use **? → Check for updates and install** in the installed app to upgrade it. Both modes can use their last complete copy offline.

Press **Ctrl+S / ⌘S** or **? → Download offline HTML** to save a standalone single-file copy that works offline and never updates itself automatically.

- **iPhone / iPad**: in Safari, tap Share → Add to Home Screen → Add.
- **Android**: in Chrome, open the ⋮ menu and choose Install or Add to Home screen.

## Languages

`v001 · Beta` supports **English** and **Traditional Chinese (Taiwan)** (`zh-TW`), with Automatic detection falling back to English for unsupported primary languages. Only your preferences and calculator inputs are stored locally in your browser.

## Version history

Open **?** and expand **Version history** while online to open or download earlier published builds.

## Development

Use Node.js 22.15+ or 24+ and Git. Run from the project root:

```sh
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

Fill all 18 localized display names in `tools/directory-names.json` before publishing (already populated). Use `node tools/publish.mjs` on clean `main` after release authorization.

## Disclaimer

Calculations are educational simulations only. Assumed ETF returns do not account for market volatility, taxes, or fund fees unless you enter a net expected return. This tool does not provide financial advice.

## Author and license

I write under the pen name TaiOne, which sounds like Taiwan. If these little tools make your day a bit easier, I hope they’ll bring Taiwan a little closer to your heart.

[MIT License](LICENSE) · [Handoff](docs/HANDOFF.md)
