// "Erneut bestellen": alte Bestellung → Warenkorb (nachbestellen.js) und wo es in
// index.html hängt. Läuft ohne Datenbank und Netz: npm test
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');
const { korbAusBestellung, zusammenfuehren, zeitfensterAusTitel, imZeitfenster } = require('../nachbestellen');

const MITTAG = zeitfensterAusTitel('Mittagsangebote (Di.-Fr. 11:00-14:00 Uhr)');
// 08.12.2026 ist ein Dienstag, 07.12.2026 ein Montag (Ruhetag). Winterzeit: Beckum = UTC+1.
const DI_MITTAG = new Date('2026-12-08T11:30:00Z');   // Di 12:30 in Beckum
const DI_ABEND  = new Date('2026-12-08T17:00:00Z');   // Di 18:00
const MO_MITTAG = new Date('2026-12-07T11:30:00Z');   // Mo 12:30

// Karte, wie karteLesen in index.html sie hereinreicht (Preise wie auf der Seite)
function karte(mehr = {}) {
  const zutaten = ['Salami', 'Pilze', 'Scampi'];
  return {
    idBasis: 1000,
    jetzt: DI_ABEND,
    artikel: {
      '1 Margherita':               { art: 'pizza', preise: { 20: 4, 28: 6.5, 32: 9 }, preis: 4, ausverkauft: false, zeit: null },
      '2 Salami':                   { art: 'pizza', preise: { 20: 5.5, 28: 7, 32: null }, preis: 5.5, ausverkauft: false, zeit: null },
      'Familienpizza 40 cm':        { art: 'familie', preis: 20, ausverkauft: false, zeit: null },
      'Cola':                       { art: 'fest', preis: 2.5, ausverkauft: false, zeit: null },
      'Tiramisu':                   { art: 'fest', preis: 5.5, ausverkauft: true, zeit: null },
      '76 Pizzabrötchen mit Kräutercreme': { art: 'fest', preis: 4, ausverkauft: false, zeit: null },
      'Mittagsangebot Pizza':       { art: 'fest', preis: 10.5, ausverkauft: false, zeit: MITTAG },
      'Coca Cola 0,33 L':           { art: 'fest', preis: 2.5, ausverkauft: false, zeit: null },   // Zusatzartikel
    },
    pizzaExtraPreis: (z, g) => zutaten.includes(z) ? { 20: 1.5, 28: 1.5, 32: 1.5 }[g] : null,
    familie: { extras: zutaten, preis: 1.5, frei: 3 },
    ...mehr,
  };
}

test('Preise kommen aus der Karte, nie aus der alten Bestellung', () => {
  const r = korbAusBestellung([
    { name: '76 Pizzabrötchen mit Kräutercreme', price: 0.01, qty: 2, extraDetails: [], note: '' },
  ], karte());
  assert.deepEqual(r.fehlt, []);
  assert.equal(r.korb.length, 1);
  const p = r.korb[0];
  assert.equal(p.basePreis, 4);
  assert.equal(p.preis, 8);
  assert.equal(p.qty, 2);
});

test('Format wie eine Position aus speiseInWarenkorb', () => {
  const [p] = korbAusBestellung([{ name: 'Cola', price: 2.5, qty: 1, extraDetails: [], note: 'kalt', _id: 'x' }], karte()).korb;
  assert.deepEqual(Object.keys(p).sort(), ['basePreis', 'extraDetails', 'id', 'name', 'note', 'preis', 'qty']);
  assert.equal(typeof p.id, 'number');
  assert.equal(p.note, 'kalt');
  assert.equal('_id' in p, false);
});

test('Pizza mit Größe und Extras: Grundpreis der Größe plus Extra-Preise der Größe', () => {
  const r = korbAusBestellung([
    { name: '1 Margherita', price: 99, qty: 1, extraDetails: [{ name: '32 cm', price: 0 }, { name: 'Salami', price: 9 }, { name: 'Scampi', price: 9 }] },
    { name: '1 Margherita', price: 99, qty: 3, extraDetails: [{ name: '20 cm', price: 0 }] },
  ], karte());
  assert.deepEqual(r.fehlt, []);
  assert.equal(r.korb[0].basePreis, 12);
  assert.deepEqual(r.korb[0].extraDetails, [{ name: '32 cm', price: 0 }, { name: 'Salami', price: 1.5 }, { name: 'Scampi', price: 1.5 }]);
  assert.equal(r.korb[1].basePreis, 4);
  assert.equal(r.korb[1].preis, 12);
});

test('Pizza: Größe, die es nicht mehr gibt, ohne Größe oder unbekanntes Extra → weglassen und melden', () => {
  const r = korbAusBestellung([
    { name: '2 Salami', qty: 1, extraDetails: [{ name: '32 cm', price: 0 }] },
    { name: '1 Margherita', qty: 1, extraDetails: [{ name: '20 cm', price: 0 }, { name: 'Trüffel', price: 5 }] },
    { name: '1 Margherita', qty: 1, extraDetails: [] },
  ], karte());
  assert.equal(r.korb.length, 0);
  assert.deepEqual(r.fehlt, ['2 Salami', '1 Margherita', '1 Margherita']);
});

test('Familienpizza: drei Zutaten frei, jede weitere zum festen Preis', () => {
  const r = korbAusBestellung([
    { name: 'Familienpizza 40 cm', qty: 1, extraDetails: ['Salami', 'Pilze', 'Scampi', 'Salami'].map(name => ({ name, price: 0 })) },
    { name: 'Familienpizza 40 cm', qty: 1, extraDetails: [{ name: 'Ananas', price: 0 }] },
  ], karte());
  assert.equal(r.korb.length, 1);
  assert.deepEqual(r.korb[0].extraDetails.map(e => e.price), [0, 0, 0, 1.5]);
  assert.equal(r.korb[0].basePreis, 21.5);
  assert.deepEqual(r.fehlt, ['Familienpizza 40 cm']);
});

test('Unbekannt, ausverkauft oder fester Artikel mit Extras → weglassen und melden', () => {
  const r = korbAusBestellung([
    { name: 'Pizza Hawaii', qty: 1, extraDetails: [] },
    { name: 'Tiramisu', qty: 1, extraDetails: [] },
    { name: 'Cola', qty: 1, extraDetails: [{ name: 'Eis', price: 0 }] },
    { name: 'Coca Cola 0,33 L', qty: 1 },
  ], karte());
  assert.deepEqual(r.fehlt, ['Pizza Hawaii', 'Tiramisu', 'Cola']);
  assert.deepEqual(r.korb.map(p => [p.name, p.basePreis]), [['Coca Cola 0,33 L', 2.5]]);
});

test('Mittagsangebot nur im Zeitfenster, sonst weglassen und mit Zeit melden', () => {
  const alt = [{ name: 'Mittagsangebot Pizza', price: 1, qty: 1, extraDetails: [] }];
  const drin = korbAusBestellung(alt, karte({ jetzt: DI_MITTAG }));
  assert.equal(drin.korb.length, 1);
  assert.equal(drin.korb[0].basePreis, 10.5);
  for (const jetzt of [DI_ABEND, MO_MITTAG, undefined]) {
    const r = korbAusBestellung(alt, karte({ jetzt }));
    assert.equal(r.korb.length, 0);
    assert.deepEqual(r.fehlt, []);
    assert.deepEqual(r.zeitlich, [{ name: 'Mittagsangebot Pizza', zeit: 'Di.-Fr. 11:00-14:00 Uhr' }]);
  }
});

test('Zeitfenster aus dem Kategorietitel', () => {
  assert.deepEqual(MITTAG, { text: 'Di.-Fr. 11:00-14:00 Uhr', tage: [2, 3, 4, 5], von: 660, bis: 840 });
  assert.equal(zeitfensterAusTitel('🍕Pizza'), null);
  // "Mittag" ohne lesbare Zeit: nie offen
  const unklar = zeitfensterAusTitel('Mittagsangebote');
  assert.deepEqual(unklar.tage, []);
  assert.equal(imZeitfenster(unklar, DI_MITTAG), false);
  // Grenzen: 11:00 offen, 14:00 zu (Sommerzeit-unabhängig über Europe/Berlin)
  assert.equal(imZeitfenster(MITTAG, new Date('2026-12-08T10:00:00Z')), true);
  assert.equal(imZeitfenster(MITTAG, new Date('2026-12-08T13:00:00Z')), false);
  assert.equal(imZeitfenster(MITTAG, new Date('2026-07-07T09:00:00Z')), true);   // Di 11:00 Sommerzeit
  assert.equal(imZeitfenster(MITTAG, new Date('2026-12-12T11:30:00Z')), false);  // Samstag
});

test('Gratisgabe, leere und kaputte Positionen fallen still weg; Menge und Anmerkung begrenzt', () => {
  const r = korbAusBestellung([
    { name: '1 Margherita (GRATIS)', qty: 1, extraDetails: [{ name: '20 cm', price: 0 }] },
    null, 'x', { name: '' }, { qty: 2 },
    { name: 'Cola', qty: 500, note: 'a'.repeat(300) },
    { name: 'Cola', qty: -3, note: '  ohne Eis  ' },
  ], karte());
  assert.deepEqual(r.fehlt, []);
  assert.deepEqual(r.korb.map(p => p.qty), [99, 1]);
  assert.equal(r.korb[0].note.length, 150);
  assert.equal(r.korb[1].note, 'ohne Eis');
  assert.deepEqual(korbAusBestellung('kaputt', karte()), { korb: [], fehlt: [], zeitlich: [] });
});

test('zusammenführen: gleiche Zeile zählt hoch, andere Extras oder Anmerkung bleiben eigene Zeile', () => {
  const bestehend = [
    { id: 1, name: 'Cola', preis: 2.5, basePreis: 2.5, qty: 1, extraDetails: [], note: '' },
    { id: 2, name: 'Coca Cola 0,33 L', preis: 2.5, upsell: true },   // so legt addUpsellItem ab
  ];
  const neu = korbAusBestellung([
    { name: 'Cola', qty: 2 }, { name: 'Cola', qty: 1, note: 'kalt' }, { name: 'Coca Cola 0,33 L', qty: 1 },
  ], karte()).korb;
  const k = zusammenfuehren(bestehend, neu);
  assert.equal(k.length, 3);
  assert.deepEqual([k[0].qty, k[0].preis], [3, 7.5]);
  assert.deepEqual([k[1].qty, k[1].preis], [2, 5]);
  assert.equal(k[2].note, 'kalt');
  assert.equal(bestehend.length, 2, 'der alte Warenkorb wird nicht verändert');
});

// ─── Wo es hängt (nur gelesen, ohne Start) ───
const wurzel = path.join(__dirname, '..');
const index  = fs.readFileSync(path.join(wurzel, 'index.html'), 'utf8');

test('index.html: liest reorderItems/reorderMode einmal, löscht sie und nutzt nachbestellen.js', () => {
  assert.match(index, /<script src="nachbestellen\.js"><\/script>/);
  assert.match(index, /localStorage\.removeItem\(EINTRAEGE\);\s*localStorage\.removeItem\(ART\);/);
  assert.match(index, /EINTRAEGE = 'reorderItems', ART = 'reorderMode'/);
  assert.match(index, /Nachbestellen\.korbAusBestellung\(g\.items, karteLesen\(gesperrt\)\)/);
  // nicht in der erzeugten Karte
  const start = index.indexOf('KARTE:START'), ende = index.indexOf('KARTE:ENDE');
  assert.ok(index.indexOf('nachbestellen.js') > ende || index.indexOf('nachbestellen.js') < start);
});

test('Karte: Titel der Mittagsangebote ergibt ein lesbares Zeitfenster', () => {
  const m = /<h2 class="category-title" id="mittagsangebote">([^<]*)<\/h2>/.exec(index);
  assert.ok(m, 'Kategorie mittagsangebote fehlt');
  const z = zeitfensterAusTitel(m[1]);
  assert.ok(z && z.tage.length && z.bis > z.von, m[1]);
});

test('account.html zeigt die Anmerkung als Text, nicht als „${i.note}“', () => {
  const account = fs.readFileSync(path.join(wurzel, 'account.html'), 'utf8');
  assert.doesNotMatch(account, /'[^'\n]*\(\$\{i\.note\}\)[^'\n]*'/);
  assert.match(account, /\(\$\{esc\(i\.note\)\}\)/);
});
