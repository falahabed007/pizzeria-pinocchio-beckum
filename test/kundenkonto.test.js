// Bestellung dem Kundenkonto zuordnen (kundenkonto.js) und wo es in server.js
// und index.html hängt. Läuft ohne Datenbank, ohne .env und ohne node_modules: npm test
// Statt jsonwebtoken steht hier ein Prüfer mit demselben Verhalten wie jwt.verify:
// gibt den Inhalt eines gültigen Tokens zurück, wirft bei allem anderen.
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');
const { kundenIdAusKopf } = require('../kundenkonto');

const ID = '65a1b2c3d4e5f60718293a4b';
const TOKENS = {
  kunde:      { id: ID, email: 'gast@example.org' },
  admin:      { role: 'admin' },
  adminMitId: { role: 'admin', id: ID },
  leer:       {},
  idLeer:     { id: '' },
  idKurz:     { id: 'abc' },
  idObjekt:   { id: { $ne: null } },
  idZahl:     { id: 12345 },
  idLang:     { id: ID + 'ff' },
  zahl:       42,
};
const pruefen = t => {
  if (!Object.prototype.hasOwnProperty.call(TOKENS, t)) throw new Error('invalid signature');
  return TOKENS[t];
};

test('gültiges Kunden-Token → Kunden-ID', () => {
  assert.equal(kundenIdAusKopf('Bearer kunde', pruefen), ID);
  assert.equal(kundenIdAusKopf('Bearer  kunde ', pruefen), ID);
});

test('ohne Token oder ohne Bearer → Gastbestellung', () => {
  for (const kopf of [undefined, null, '', 'Bearer ', 'Bearer    ', 'Basic kunde', 'kunde', ['Bearer kunde'], 42]) {
    assert.equal(kundenIdAusKopf(kopf, pruefen), null, String(kopf));
  }
});

test('abgelaufenes, kaputtes oder fremd signiertes Token → Gastbestellung, kein Fehler', () => {
  for (const t of ['abgelaufen', 'kaputt', 'a.b.c']) {
    assert.doesNotThrow(() => kundenIdAusKopf('Bearer ' + t, pruefen));
    assert.equal(kundenIdAusKopf('Bearer ' + t, pruefen), null);
  }
});

test('Admin-Token (gleiches Geheimnis) ist kein Kunde', () => {
  assert.equal(kundenIdAusKopf('Bearer admin', pruefen), null);
  assert.equal(kundenIdAusKopf('Bearer adminMitId', pruefen), null);
});

test('Token ohne brauchbare ID → Gastbestellung', () => {
  for (const t of ['leer', 'idLeer', 'idKurz', 'idObjekt', 'idZahl', 'idLang', 'zahl']) {
    assert.equal(kundenIdAusKopf('Bearer ' + t, pruefen), null, t);
  }
});

// ─── Wo es hängt (nur gelesen, ohne Start) ───
const wurzel = path.join(__dirname, '..');
const ohneKommentare = t => t.split('\n').map(z => z.replace(/(^|\s)\/\/.*$/, '$1')).join('\n');
const server = ohneKommentare(fs.readFileSync(path.join(wurzel, 'server.js'), 'utf8'));
const index  = fs.readFileSync(path.join(wurzel, 'index.html'), 'utf8');
const route = (start, ende) => {
  const i = server.indexOf(start);
  assert.ok(i > 0, start);
  return server.slice(i, server.indexOf(ende, i + start.length));
};

test('server.js: beide Bestellwege speichern die Kunden-ID', () => {
  assert.match(server, /require\('\.\/kundenkonto'\)/);
  assert.match(server, /function kundeAusAnfrage\(req\)[\s\S]*?kundenIdAusKopf\(req\.headers\.authorization, t => jwt\.verify\(t, process\.env\.JWT_SECRET\)\)/);
  const bar = route("app.post('/api/orders'", "app.get('/api/orders/status/");
  assert.match(bar, /const userId = kundeAusAnfrage\(req\);/);
  assert.doesNotMatch(bar, /jwt\.verify/);
  assert.match(bar, /new Order\(\{[\s\S]*userId/);
  const online = route("app.post('/api/create-stripe-checkout'", "app.post('/api/stripe-webhook'");
  assert.match(online, /new Order\(\{[\s\S]*userId: kundeAusAnfrage\(req\)/);
  // Verlauf und "Erneut bestellen" suchen über userId
  assert.match(route("app.get('/api/account/orders'", 'app.post('), /Order\.find\(\{ userId: req\.user\.id \}\)/);
});

test('index.html: Bar- und Online-Bestellung schicken das Kunden-Token mit', () => {
  assert.match(index, /function bestellKopf\(\)[\s\S]*?localStorage\.getItem\('customerToken'\)[\s\S]*?'Bearer ' \+ t/);
  const bar = index.slice(index.indexOf("fetch(BACKEND_URL + '/api/orders'"));
  assert.match(bar.slice(0, 200), /headers: bestellKopf\(\)/);
  const online = index.slice(index.indexOf('fetch(`${BACKEND_URL}${endpoint}`'));
  assert.match(online.slice(0, 200), /headers: bestellKopf\(\)/);
});
