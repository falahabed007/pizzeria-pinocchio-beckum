// „Beliebt“ (beliebt.js, beliebt-server.js): Namen zurückführen, zählen, auswählen,
// Anschlussstellen. Läuft ohne Datenbank: npm test
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');
const B = require('../beliebt');
const S = require('../beliebt-server');

const wurzel = path.join(__dirname, '..');
const index  = fs.readFileSync(path.join(wurzel, 'index.html'), 'utf8');
const server = fs.readFileSync(path.join(wurzel, 'server.js'), 'utf8');
const MENU = require('../Menue/menu.json');
const KARTE = B.kartenIndex(MENU);
const zu = n => { const a = B.zurueckfuehren(n, KARTE); return a ? a.name : null; };

test('Namen wie die Seite sie bildet → Kartenartikel', () => {
  assert.equal(zu('1 Margherita'), '1 Margherita');                 // openPizza: Nummer + Name, Größe als Extra
  assert.equal(zu('01 Margherita'), '1 Margherita');                // mit führender Null
  assert.equal(zu('  1   margherita '), '1 Margherita');
  assert.equal(zu('Familienpizza 40 cm'), 'Familienpizza 40 cm');   // openPizzaPopup: ohne Nummer
  assert.equal(zu('202 Pizzabrötchen mit Käse'), '82 Pizzabrötchen mit Käse');   // „Dazu noch etwas?“: eigene Nummer, gleicher Name
  assert.equal(zu('Margherita (28 cm)'), '1 Margherita');           // Größe am Namen
  assert.equal(zu('Margherita 28 cm'), '1 Margherita');
  assert.equal(zu('Pizza Margherita 22 cm (GRATIS)'), null);        // Gratisgabe zählt nicht
  assert.equal(zu('Unbekanntes Gericht'), null);
  assert.equal(zu(''), null);
});

test('Getränke, Mittagsangebote und Abholer-Angebote zählen nicht', () => {
  for (const n of ['Cola', 'Mineralwasser', 'Mittagsangebot Pizza', 'Super Angebot 1', 'Maxi Angebot']) {
    const a = B.zurueckfuehren(n, KARTE);
    assert.ok(!a || a.zaehlt === false, n);
  }
  for (const n of ['1 Margherita', '50 Spaghetti Bolognese', '82 Pizzabrötchen mit Käse', 'Familienpizza 40 cm', 'Tiramisu']) {
    assert.equal(B.zurueckfuehren(n, KARTE).zaehlt, true, n);
  }
});

function bestellung(...items) { return { items: items.map(([name, qty]) => ({ name, qty })) }; }

test('Zählen: nach Menge sortiert, nur Namen, höchstens 12', () => {
  const liste = [];
  for (let i = 0; i < 10; i++) liste.push(bestellung(['1 Margherita', 2], ['Cola', 3], ['50 Spaghetti Bolognese', 1]));
  liste.push(bestellung(['202 Pizzabrötchen mit Käse', 4], ['Mittagsangebot Pizza', 5], ['Super Angebot 1', 6], ['Familienpizza 40 cm', 1]));
  const r = B.zaehlen(liste, KARTE);
  assert.equal(r.positionen, 20 + 10 + 4 + 1);                     // ohne Cola, Mittags- und Abholer-Angebot
  assert.deepEqual(r.artikel, ['1 Margherita', '50 Spaghetti Bolognese', '82 Pizzabrötchen mit Käse', 'Familienpizza 40 cm']);
  assert.ok(r.artikel.every(n => typeof n === 'string'));
  const viele = [];
  for (let i = 0; i < 20; i++) viele.push(bestellung([MENU.kategorien[0].items[i % 20].num + ' ' + MENU.kategorien[0].items[i % 20].name, 2]));
  assert.equal(B.zaehlen(viele, KARTE).artikel.length, 12);
});

test('Unter 30 gezählten Positionen: leere Liste', () => {
  const wenig = [bestellung(['1 Margherita', 10], ['Cola', 50]), bestellung(['50 Spaghetti Bolognese', 19])];
  const r = B.zaehlen(wenig, KARTE);
  assert.equal(r.positionen, 29);
  assert.deepEqual(r.artikel, []);
  assert.deepEqual(B.zaehlen([], KARTE).artikel, []);
  assert.equal(B.zaehlen([bestellung(['1 Margherita', 30])], KARTE).artikel.length, 1);
});

test('Auswahl der Seite: nur was es gibt, nicht ausverkauft, höchstens 6', () => {
  const karte = ['1 Margherita', '2 Salami', '50 Spaghetti Bolognese', '82 Pizzabrötchen mit Käse', 'Familienpizza 40 cm', '10 Tonno', '17 Hawaii', '18 Diavolo']
    .map(n => ({ schluessel: B.schluessel(n), ausverkauft: n === '2 Salami' }));
  const namen = ['2 Salami', '1 Margherita', 'Gibt es nicht', '50 Spaghetti Bolognese', '82 Pizzabrötchen mit Käse', 'Familienpizza 40 cm', '10 Tonno', '17 Hawaii', '18 Diavolo'];
  assert.deepEqual(B.auswahl(namen, karte), [0, 2, 3, 4, 5, 6]);
  assert.deepEqual(B.auswahl([], karte), []);
});

test('Server: zählt nur echte Bestellungen der letzten 60 Tage, ohne Zahlen in der Antwort', async () => {
  let abfrage = null;
  const Order = { find(q) { abfrage = q; return { select() { return { lean: async () => [bestellung(['1 Margherita', 30])] }; } }; } };
  const jetzt = new Date('2026-12-06T12:00:00Z');
  const artikel = await S.berechnen({ Order, menuDatei: path.join(wurzel, 'Menue', 'menu.json'), jetzt });
  assert.deepEqual(artikel, ['1 Margherita']);
  assert.deepEqual(abfrage.status, { $nin: ['cancelled', 'awaiting_payment'] });
  assert.equal(abfrage.createdAt.$gte.toISOString(), '2026-10-07T12:00:00.000Z');
  assert.ok(!('source' in abfrage));                                // Web und Kasse
});

test('Anschlussstellen', () => {
  assert.match(server, /require\('\.\/beliebt-server'\)\(app, \{ Order, menuDatei: path\.join\(__dirname, 'Menue', 'menu\.json'\) \}\)/);
  assert.match(index, /<section id="beliebt" class="beliebt"[^>]*hidden><\/section>/);
  const i = index.indexOf('id="beliebt"');
  assert.ok(i > index.indexOf('id="wie-letztes-mal"') && i < index.indexOf('<!-- KARTE:START'));
  assert.match(index, /<script src="beliebt\.js"><\/script>/);
  assert.match(index, /Beliebt\.starten\(\{ backend: window\.FLUEVATE_BACKEND, abschnitt: 'beliebt' \}\)/);
  const quelle = fs.readFileSync(path.join(wurzel, 'beliebt.js'), 'utf8');
  assert.match(quelle, /el\.click\(\)/);                             // Original-Eintrag auslösen
  assert.doesNotMatch(quelle, /warenkorb|localStorage/);
});

test('Pinocchio Beckum: Namen der Karte ohne Allergen-Kennzeichen (<sup>) lesen', () => {
  const quelle = fs.readFileSync(path.join(wurzel, 'beliebt.js'), 'utf8');
  assert.match(quelle, /function ohneAllergene\(h3\)[\s\S]*querySelectorAll\('sup'\)[\s\S]*remove\(\)/);
  assert.doesNotMatch(quelle, /h3\.innerText/);
});
