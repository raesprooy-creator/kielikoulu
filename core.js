/*
 * Kielikoulu: ydinlogiikka (ei DOM-riippuvuuksia, testattavissa Nodella)
 *  - parseDeck: lukee sanalistan markdown-taulukoista
 *  - grade / speechMatch: vastausten tarkistus
 *  - review / buildSession / assign: kertausalgoritmi (Leitner-laatikot) ja harjoitusten valinta
 *  - applyXp / viewStats: XP ja putki
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY = 86400000;
  // Kertausvälit päivinä laatikoittain (0 = tänään uudelleen, 5 = opittu)
  const INTERVALS = [0, 1, 3, 7, 14, 30];

  /* ---------- apurit ---------- */

  function shuffle(arr, rng) {
    rng = rng || Math.random;
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function stripParens(s) {
    return s.replace(/\s*\([^)]*\)/g, '').trim();
  }

  // Vertailumuoto 1: ei isoja kirjaimia, ei välimerkkejä
  function strict(s) {
    return String(s).toLowerCase().replace(/[.,!?;:"“”'’()¿¡]/g, '').replace(/\s+/g, ' ').trim();
  }

  // Vertailumuoto 2: myös diakriitit pois (ä->a, ü->u, ß->ss)
  function fold(s) {
    return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/ß/g, 'ss').replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
  }

  function lev(a, b) {
    const m = a.length, n = b.length;
    const d = [];
    for (let i = 0; i <= m; i++) { d.push([i]); }
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
    }
    return d[m][n];
  }

  function todayNumber(now) {
    now = now === undefined ? Date.now() : now;
    const off = new Date(now).getTimezoneOffset() * 60000;
    return Math.floor((now - off) / DAY);
  }

  /* ---------- sanalistan parseri ---------- */

  function splitRow(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|')) s = s.slice(0, -1);
    return s.split('|').map(c => c.trim());
  }

  function isSep(line) {
    const t = line.trim();
    return /^\|[\s\-:|]+\|$/.test(t) && t.indexOf('-') >= 0;
  }

  function makeCard(fi, target, note, section, hard) {
    // Suluissa oleva osa kohdekielessä (esim. "(monikko)") siirretään muistiinpanoksi
    const m = target.match(/^(.*?)\s*\((.*)\)\s*$/);
    if (m && m[1]) {
      target = m[1].trim();
      note = note ? m[2] + ' · ' + note : m[2];
    }
    const fiMain = stripParens(fi);
    return {
      fi: fi,
      fiMain: fiMain,
      target: target,
      note: note || '',
      section: section,
      hard: !!hard,
      answers: {
        fi: fiMain.split(/\s*[,\/]\s*/).filter(Boolean),
        t: target.split(/\s+\/\s+/).filter(Boolean)
      }
    };
  }

  /*
   * Muoto:
   *   ## Otsikko            -> osio
   *   | Suomi | Kohde | Huom | -> sanakortit (3. sarake: huomautus; "Perfekti"-sarake tekee oman kortin)
   *   ## Lauseet            -> | Suomi | Kohde | -> lauseen rakentaminen
   *   ## ...virheet / kuvioita -> muistilista (numeroitu tai viivalista)
   *   (!) suomenkielisen sanan perässä = vaikea sana, aloitetaan ensin
   */
  function parseDeck(md) {
    const lines = md.split(/\r?\n/);
    const deck = { cards: [], sentences: [], tips: [] };
    const seen = new Set();
    let section = '', kind = 'vocab', header = null;

    const addCard = (c) => {
      const key = c.fi + '|' + c.target;
      if (!c.fi || !c.target || seen.has(key)) return;
      seen.add(key);
      deck.cards.push(c);
    };

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const t = raw.trim();
      if (!t) continue;
      if (t.startsWith('## ')) {
        section = t.slice(3).trim();
        const low = section.toLowerCase();
        kind = low.indexOf('lauseet') >= 0 ? 'sentences'
          : (low.indexOf('virheet') >= 0 || low.indexOf('kuvioita') >= 0 || low.indexOf('muistilista') >= 0) ? 'tips'
          : 'vocab';
        header = null;
        continue;
      }
      if (t.startsWith('#')) continue;
      if (t.startsWith('|')) {
        if (isSep(t)) continue;
        if (isSep(lines[i + 1] || '')) { header = splitRow(t); continue; }
        const cells = splitRow(t);
        if (cells.length < 2) continue;
        let fi = cells[0], hard = false;
        if (/\(!\)\s*$/.test(fi)) { hard = true; fi = fi.replace(/\s*\(!\)\s*$/, ''); }
        if (kind === 'sentences') {
          if (fi && cells[1]) deck.sentences.push({ fi: fi, target: cells[1], section: section, hard: hard });
          continue;
        }
        if (kind === 'tips') continue;
        const h3 = header && header[2] ? header[2].toLowerCase() : '';
        if (h3.indexOf('perfekti') >= 0 && cells[2]) {
          addCard(makeCard(fi, cells[1], 'Perfekti: ' + cells[2], section, hard));
          addCard(makeCard(fi + ' (perfekti)', cells[2], 'Perusmuoto: ' + cells[1], section, hard));
        } else {
          let note = cells[2] || '';
          if (note && h3.indexOf('esimerkki') >= 0) note = 'Esim. ' + note;
          addCard(makeCard(fi, cells[1], note, section, hard));
        }
        continue;
      }
      if (kind === 'tips') {
        if (/^\s+\S/.test(raw) && deck.tips.length) {
          deck.tips[deck.tips.length - 1].text += ' ' + t;
        } else {
          deck.tips.push({ section: section, text: t.replace(/^\d+\.\s*/, '').replace(/^[-*]\s*/, '') });
        }
      }
    }
    return deck;
  }

  /* ---------- vastausten tarkistus ---------- */

  function withoutArticle(x) {
    let m = x.match(/^(der|die|das|ein|eine|einen|il|lo|la|le|gli|i|un|una|uno)\s+(.+)$/i);
    if (m) return m[2];
    m = x.match(/^l['’](.+)$/i);
    if (m) return m[1];
    return null;
  }

  /* Palauttaa: 'empty' | 'exact' | 'loose' (diakriitit eri) | 'article' (artikkeli puuttuu) | 'wrong' */
  function grade(answer, accepted, opts) {
    opts = opts || {};
    const a = strict(answer);
    if (!a) return 'empty';
    for (const x of accepted) if (strict(x) === a) return 'exact';
    const fa = fold(answer);
    for (const x of accepted) if (fold(x) === fa) return 'loose';
    if (opts.articles) {
      for (const x of accepted) {
        const rest = withoutArticle(x);
        if (rest && fold(rest) === fa) return 'article';
      }
    }
    return 'wrong';
  }

  function speechMatch(transcripts, target) {
    const t = fold(target);
    if (!t) return false;
    const tol = t.length > 8 ? 2 : t.length > 4 ? 1 : 0;
    return transcripts.some(x => {
      const f = fold(x);
      return f === t || lev(f, t) <= tol;
    });
  }

  /* ---------- kertaus ---------- */

  function review(st, rating, todayN) {
    const s = st ? Object.assign({}, st) : { box: 0, due: todayN, seen: 0, right: 0, wrong: 0 };
    s.seen++;
    if (rating === 'again') {
      s.wrong++; s.box = 0; s.due = todayN;
    } else {
      s.right++;
      s.box = Math.min(INTERVALS.length - 1, s.box + (rating === 'easy' ? 2 : 1));
      s.due = todayN + INTERVALS[s.box];
    }
    return s;
  }

  function counts(deck, store, todayN) {
    const r = { total: deck.cards.length, fresh: 0, due: 0, learned: 0 };
    for (const c of deck.cards) {
      const st = store[c.id];
      if (!st) r.fresh++;
      else {
        if (st.due <= todayN) r.due++;
        if (st.box >= 4) r.learned++;
      }
    }
    return r;
  }

  /* Valitsee harjoiteltavat: erääntyneet, uudet (rajattu määrä), sitten täytteeksi muut */
  function buildSession(items, store, todayN, o) {
    o = o || {};
    const size = o.size || 10, newLimit = o.newLimit === undefined ? 4 : o.newLimit, rng = o.rng || Math.random;
    const due = [], fresh = [], rest = [];
    for (const c of items) {
      const st = store[c.id];
      if (!st) fresh.push(c);
      else if (st.due <= todayN) due.push(c);
      else rest.push(c);
    }
    due.sort((a, b) => (store[a.id].box - store[b.id].box) || ((b.hard ? 1 : 0) - (a.hard ? 1 : 0)) || (rng() - 0.5));
    fresh.sort((a, b) => (b.hard ? 1 : 0) - (a.hard ? 1 : 0)); // vaikeat ensin, muuten listan järjestys
    rest.sort((a, b) => (store[a.id].box - store[b.id].box) || (rng() - 0.5));
    const out = [], used = new Set();
    const add = (arr, max) => {
      for (const c of arr) {
        if (out.length >= max) break;
        if (!used.has(c.id)) { used.add(c.id); out.push(c); }
      }
    };
    const nNew = Math.min(newLimit, fresh.length);
    add(due, size - nNew);
    add(fresh, out.length + nNew);
    add(due, size);
    add(fresh, size);
    add(rest, size);
    return out;
  }

  /* Kortit, joissa virheitä on enemmän kuin oikeita vastauksia, tai vaikeaksi merkityt joita ei vielä osata */
  function mistakeCards(deck, store) {
    return deck.cards.filter(c => {
      const st = store[c.id];
      if (!st) return false;
      return st.wrong > st.right || (c.hard && st.box <= 2);
    });
  }

  const PLAN = [
    { type: 'mc', dir: 't2fi' },
    { type: 'mc', dir: 'fi2t' },
    { type: 'type', dir: 'fi2t' },
    { type: 'listen', dir: 'fi2t' },
    { type: 'speak', dir: 'fi2t' },
    { type: 'type', dir: 't2fi' }
  ];

  /* Muodostaa harjoituslistan korteista. caps: {tts, stt} kertoo ääniominaisuuksien tuen */
  function assign(cards, sentences, store, mode, rng, caps) {
    rng = rng || Math.random;
    caps = caps || { tts: true, stt: true };
    const items = [];
    cards.forEach((c, idx) => {
      const st = store[c.id];
      let p;
      if (mode === 'listen') {
        p = (idx % 2 === 0) ? { type: 'listen', dir: 'fi2t' } : { type: 'speak', dir: 'fi2t' };
      } else {
        p = st ? PLAN[Math.min(st.box, PLAN.length - 1)] : PLAN[0];
      }
      if (p.type === 'listen' && !caps.tts) p = PLAN[2];
      if (p.type === 'speak' && !caps.tts) p = PLAN[5];
      items.push({ type: p.type, dir: p.dir, card: c });
    });
    const out = shuffle(items, rng);
    // lauseet sijoitetaan väliin
    const sents = (sentences || []).map(s => ({ type: 'build', sentence: s }));
    sents.forEach((s, k) => {
      const pos = Math.min(out.length, Math.floor(out.length * (k + 1) / (sents.length + 1)) + 1);
      out.splice(pos, 0, s);
    });
    return out;
  }

  /* Monivalinnan vaihtoehdot: oikea + 3 häiriötä, mieluiten samasta osiosta */
  function pickOptions(card, deck, dir, n, rng) {
    n = n || 3; rng = rng || Math.random;
    const key = dir === 'fi2t' ? 'target' : 'fiMain';
    const correct = card[key];
    const bad = new Set(dir === 'fi2t' ? card.answers.t : card.answers.fi);
    const others = deck.cards.filter(c => c !== card && c[key] !== correct);
    const same = shuffle(others.filter(c => c.section === card.section), rng);
    const diff = shuffle(others.filter(c => c.section !== card.section), rng);
    const opts = [{ text: correct, correct: true }];
    const used = new Set([correct]);
    for (const c of same.concat(diff)) {
      if (opts.length >= n + 1) break;
      const txt = c[key];
      const overlap = (dir === 'fi2t' ? c.answers.t : c.answers.fi).some(x => bad.has(x));
      if (used.has(txt) || overlap) continue;
      used.add(txt);
      opts.push({ text: txt, correct: false });
    }
    return shuffle(opts, rng);
  }

  /* ---------- XP ja putki ---------- */

  function newStats() { return { xp: 0, todayXp: 0, day: 0, streak: 0, lastActive: -1 }; }

  function applyXp(stats, amount, todayN) {
    const s = Object.assign({}, stats);
    if (s.day !== todayN) { s.todayXp = 0; s.day = todayN; }
    if (s.lastActive !== todayN) {
      s.streak = (s.lastActive === todayN - 1) ? s.streak + 1 : 1;
      s.lastActive = todayN;
    }
    s.xp += amount;
    s.todayXp += amount;
    return s;
  }

  function viewStats(stats, todayN) {
    return {
      xp: stats.xp,
      todayXp: stats.day === todayN ? stats.todayXp : 0,
      streak: (stats.lastActive === todayN || stats.lastActive === todayN - 1) ? stats.streak : 0
    };
  }

  return {
    INTERVALS, shuffle, stripParens, strict, fold, lev, todayNumber,
    parseDeck, grade, speechMatch, review, counts, buildSession, mistakeCards,
    assign, pickOptions, newStats, applyXp, viewStats
  };
});
