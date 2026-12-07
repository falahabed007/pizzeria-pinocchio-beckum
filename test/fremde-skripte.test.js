// Die Seiten laden keine Skripte von fremden Hosts. Stripe.js (js.stripe.com) stand bis 07.12.2026
// in index.html, wurde aber nie benutzt: Die Online-Zahlung leitet nur auf die Checkout-Adresse
// weiter, die der Server bei Stripe anlegt (/api/create-stripe-checkout → data.url). Stripe.js
// setzte dabei Cookies (__stripe_mid, __stripe_sid). Läuft ohne Browser: npm test
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');

const wurzel = path.join(__dirname, '..');
const SEITEN = ['index.html', 'account.html', 'impressum.html', 'datenschutz.html'];

test('keine Skripte und Stile von fremden Hosts', () => {
  for (const s of SEITEN) {
    const html = fs.readFileSync(path.join(wurzel, s), 'utf8');
    assert.doesNotMatch(html, /<script[^>]+src=["'](https?:)?\/\//i, s);
    assert.doesNotMatch(html, /<link[^>]+rel=["']stylesheet["'][^>]+href=["'](https?:)?\/\//i, s);
    assert.doesNotMatch(html, /js\.stripe\.com/, s);
  }
});

test('Online-Zahlung braucht Stripe.js nicht: kein Stripe(…)-Aufruf, Weiterleitung auf data.url', () => {
  const index = fs.readFileSync(path.join(wurzel, 'index.html'), 'utf8');
  assert.doesNotMatch(index, /\bStripe\(|window\.Stripe|redirectToCheckout/);   // „Stripe (siehe …)“ im AGB-Text ist kein Aufruf
  assert.match(index, /redirectToOnlinePayment\('\/api\/create-stripe-checkout'/);
  assert.match(index, /window\.location\.href = data\.url;/);
});
