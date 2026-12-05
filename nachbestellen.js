// ═══ ERNEUT BESTELLEN: alte Bestellung → Warenkorb ═══
// Das Kundenkonto (account.html) legt bei "Erneut bestellen" die Positionen der
// alten Bestellung in localStorage "reorderItems" (und die Bestellart in
// "reorderMode") und springt auf die Startseite. index.html liest beides einmal,
// löscht es sofort und baut daraus mit dieser Datei die Warenkorb-Positionen.
//
// Regeln:
// - Preise kommen NIE aus der alten Bestellung, sondern aus der Karte, wie sie
//   jetzt auf der Seite steht (die Seite reicht sie als "karte" herein).
// - Was es nicht mehr gibt, was ausverkauft ist oder sich nicht mehr genauso
//   zusammenstellen lässt (Größe oder Extra weg), fällt weg und landet in
//   "fehlt", damit die Seite es dem Gast sagen kann.
// - Artikel aus einer Kategorie mit Zeitfenster im Titel (die Mittagsangebote,
//   "Di.-Fr. 11:00-14:00 Uhr") nur innerhalb dieses Fensters (Uhrzeit Beckum).
//   Sonst fallen sie weg und landen in "zeitlich".
// - Gratisgaben einer früheren Aktion ("… (GRATIS)") fallen still weg.
//
// Reine Funktionen ohne DOM: läuft im Browser (window.Nachbestellen) und unter
// node --test (test/nachbestellen.test.js).
(function (wurzel) {
  'use strict';

  function rund(x) { return Math.round(x * 100) / 100; }
  function text(x) { return typeof x === 'string' ? x.trim() : ''; }

  function menge(q) {
    const n = Math.floor(Number(q));
    return Number.isFinite(n) && n >= 1 ? Math.min(n, 99) : 1;
  }

  function extrasNamen(pos) {
    return (Array.isArray(pos.extraDetails) ? pos.extraDetails : [])
      .map(e => text(e && e.name)).filter(Boolean);
  }

  // ─── Zeitfenster aus einem Kategorietitel ───
  const TAGE = { so: 0, mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6 };
  // Kürzel als eigenes Wort: "Mi" in "Mittagsangebote" ist kein Mittwoch
  const TAG = '\\b(Mo|Di|Mi|Do|Fr|Sa|So)(?:\\.|(?![A-Za-zÄÖÜäöüß]))';
  const UHR = '(\\d{1,2})[:.](\\d{2})';

  /**
   * "Mittagsangebote (Di.-Fr. 11:00-14:00 Uhr)" → { text, tage: [2,3,4,5], von: 660, bis: 840 }
   * Ohne Uhrzeit im Titel: null (nicht zeitgebunden). Steht "Mittag" im Titel, aber
   * keine lesbare Uhrzeit, gilt das Fenster als unbekannt ({ tage: [] }): nie offen.
   */
  function zeitfensterAusTitel(titel) {
    const t = text(titel);
    const zeit = new RegExp(UHR + '\\s*(?:Uhr\\s*)?[-–]\\s*' + UHR).exec(t);
    if (!zeit) return /mittag/i.test(t) ? { text: 'zur Mittagszeit', tage: [], von: 0, bis: 0 } : null;
    const von = Number(zeit[1]) * 60 + Number(zeit[2]);
    const bis = Number(zeit[3]) * 60 + Number(zeit[4]);
    let tage = [0, 1, 2, 3, 4, 5, 6];
    const spanne = new RegExp(TAG + '\\s*[-–]\\s*' + TAG).exec(t);
    if (spanne) {
      const a = TAGE[spanne[1].toLowerCase()], b = TAGE[spanne[2].toLowerCase()];
      tage = [];
      for (let d = a; ; d = (d + 1) % 7) { tage.push(d); if (d === b) break; }
    } else {
      const einzeln = t.match(new RegExp(TAG, 'g'));
      if (einzeln) tage = einzeln.map(s => TAGE[s.replace('.', '').toLowerCase()]);
    }
    const klammer = /\(([^)]*\d{1,2}[:.]\d{2}[^)]*)\)/.exec(t);
    return { text: klammer ? klammer[1].trim() : zeit[0], tage, von, bis };
  }

  // Wochentag und Minuten in Beckum (Europe/Berlin), egal wo das Gerät steht
  function ortszeit(datum) {
    const teile = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Berlin', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(datum);
    const w = {};
    teile.forEach(p => { w[p.type] = p.value; });
    const tag = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(w.weekday);
    return { tag, minuten: Number(w.hour) * 60 + Number(w.minute) };
  }

  function imZeitfenster(fenster, datum) {
    if (!fenster) return true;
    if (!(datum instanceof Date) || isNaN(datum)) return false;
    const o = ortszeit(datum);
    return fenster.tage.includes(o.tag) && o.minuten >= fenster.von && o.minuten < fenster.bis;
  }

  // Grundpreis und Extras einer Position nach der heutigen Karte, oder null
  function neuBepreisen(a, extras, karte) {
    if (a.art === 'pizza') {
      // erstes Extra ist die Größe ("20 cm" / "28 cm" / "32 cm"), Aufschlag 0: Preise sind absolut
      const m = /^(\d+)\s*cm$/.exec(extras[0] || '');
      if (!m) return null;
      const groesse = Number(m[1]);
      const grund = a.preise ? a.preise[groesse] : null;
      if (typeof grund !== 'number' || !(grund > 0)) return null;
      const details = [{ name: extras[0], price: 0 }];
      for (const z of extras.slice(1)) {
        const p = karte.pizzaExtraPreis(z, groesse);
        if (typeof p !== 'number') return null;
        details.push({ name: z, price: p });
      }
      return { grund, details };
    }

    if (a.art === 'familie') {
      // wie speiseInWarenkorb: die ersten "frei" Zutaten kosten nichts, jede weitere den festen Preis
      if (typeof a.preis !== 'number' || !(a.preis > 0)) return null;
      const f = karte.familie || {};
      const details = [];
      for (const z of extras) {
        if (!Array.isArray(f.extras) || !f.extras.includes(z)) return null;
        details.push({ name: z, price: details.length < (f.frei || 0) ? 0 : f.preis });
      }
      return { grund: a.preis, details };
    }

    if (a.art === 'fest') {
      // Artikel ohne Auswahl (openQuickAdd, Zusatzartikel). Mit Extras lässt er sich nicht sicher nachbauen.
      if (extras.length || typeof a.preis !== 'number' || !(a.preis > 0)) return null;
      return { grund: a.preis, details: [] };
    }
    return null;
  }

  /**
   * @param {Array} positionen  items der alten Bestellung (POST /api/account/reorder/:id)
   * @param {object} karte      von der Seite gelesen, siehe karteLesen in index.html
   * @returns {{ korb: Array, fehlt: string[], zeitlich: {name: string, zeit: string}[] }}
   */
  function korbAusBestellung(positionen, karte) {
    const korb = [], fehlt = [], zeitlich = [];
    const idBasis = Number(karte.idBasis) || 0;
    const artikel = karte.artikel || {};
    (Array.isArray(positionen) ? positionen : []).forEach((pos, i) => {
      if (!pos || typeof pos !== 'object') return;
      const name = text(pos.name);
      if (!name) return;
      if (/\(GRATIS\)$/.test(name)) return;           // Gratisgabe einer Aktion
      const a = Object.prototype.hasOwnProperty.call(artikel, name) ? artikel[name] : null;
      if (!a || a.ausverkauft) { fehlt.push(name); return; }
      if (a.zeit && !imZeitfenster(a.zeit, karte.jetzt)) { zeitlich.push({ name, zeit: a.zeit.text }); return; }

      const preis = neuBepreisen(a, extrasNamen(pos), karte);
      if (!preis) { fehlt.push(name); return; }

      const basePreis = rund(preis.grund + preis.details.reduce((s, e) => s + e.price, 0));
      const qty = menge(pos.qty);
      korb.push({
        id: idBasis + i, name, preis: rund(basePreis * qty), basePreis, qty,
        extraDetails: preis.details, note: text(pos.note).slice(0, 150),
      });
    });
    return { korb, fehlt, zeitlich };
  }

  // Schlüssel wie in speiseInWarenkorb: gleicher Name, gleiche Extras, gleiche Anmerkung = eine Zeile
  function schluessel(i) {
    return i.name + '|' + (i.extraDetails || []).map(e => e.name).join(',') + '|' + (i.note || '');
  }

  // Neue Positionen in den bestehenden Warenkorb legen: gleiche Zeilen zusammenfassen
  function zusammenfuehren(bestehend, neu) {
    const korb = (Array.isArray(bestehend) ? bestehend : []).slice();
    for (const n of neu) {
      const k = schluessel(n);
      const da = korb.find(i => i && !i.isFree && schluessel(i) === k);
      if (da) {
        da.qty = (da.qty || 1) + n.qty;
        da.basePreis = da.basePreis || n.basePreis;
        da.preis = rund(da.basePreis * da.qty);
      } else {
        korb.push(n);
      }
    }
    return korb;
  }

  const api = { korbAusBestellung, zusammenfuehren, zeitfensterAusTitel, imZeitfenster };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else wurzel.Nachbestellen = api;
})(typeof window !== 'undefined' ? window : this);
