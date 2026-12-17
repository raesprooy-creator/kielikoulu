/* Kielikoulu: käyttöliittymä. Ydinlogiikka on js/core.js:ssä, sisältö content/*.md-tiedostoissa. */
(() => {
  'use strict';
  const C = window.Core;
  const KEY = 'kielikoulu.v1';
  const $app = document.getElementById('app');
  const ttsOK = 'speechSynthesis' in window;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const sttOK = !!SR;

  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  let LANGS = [];
  const DECKS = {};
  let S = loadState();
  let view = 'home';
  let sess = null;   // käynnissä oleva harjoitus
  let flash = null;  // käynnissä oleva korttikertaus
  let listQuery = '';

  /* ---------- tila ---------- */

  function loadState() {
    try {
      const j = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (j && j.cards && j.stats) return j;
    } catch (e) { /* ei tallennettua tilaa */ }
    return { lang: null, cards: {}, stats: C.newStats(), goal: 50 };
  }
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* tila säilyy muistissa */ }
  }
  const today = () => C.todayNumber();
  const L = () => LANGS.find(l => l.id === S.lang) || LANGS[0];
  const D = () => DECKS[L().id];

  /* ---------- ääni ---------- */

  function speak(text, slow) {
    if (!ttsOK || !text) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(String(text).split(' / ')[0]);
      u.lang = L().tts;
      u.rate = slow ? 0.6 : 0.9;
      const voices = speechSynthesis.getVoices();
      const lang = L().tts.toLowerCase();
      const v = voices.find(x => x.lang.replace('_', '-').toLowerCase() === lang) ||
        voices.find(x => x.lang.toLowerCase().startsWith(lang.slice(0, 2)));
      if (v) u.voice = v;
      speechSynthesis.speak(u);
    } catch (e) { /* ääni ei ole välttämätön */ }
  }

  function listenOnce() {
    return new Promise((resolve, reject) => {
      let done = false;
      const r = new SR();
      r.lang = L().stt || L().tts;
      r.interimResults = false;
      r.maxAlternatives = 3;
      r.onresult = e => { done = true; resolve(Array.from(e.results[0]).map(a => a.transcript)); };
      r.onerror = e => { if (!done) { done = true; reject(new Error(e.error || 'virhe')); } };
      r.onend = () => { if (!done) { done = true; reject(new Error('ei kuultu mitään')); } };
      try { r.start(); } catch (e) { reject(e); }
    });
  }

  /* ---------- alustus ---------- */

  async function init() {
    try {
      LANGS = await (await fetch('content/languages.json', { cache: 'no-cache' })).json();
      await Promise.all(LANGS.map(async l => {
        const res = await fetch('content/' + l.file, { cache: 'no-cache' });
        const deck = C.parseDeck(await res.text());
        deck.cards.forEach(c => { c.id = l.id + '|' + c.fi + '|' + c.target; });
        deck.sentences.forEach(s => { s.id = l.id + '|s|' + s.target; });
        DECKS[l.id] = deck;
      }));
      if (!S.lang || !DECKS[S.lang]) S.lang = LANGS[0].id;
      render();
    } catch (e) {
      $app.innerHTML = '<div class="panel"><h2>Sisällön lataus epäonnistui</h2><p>' + esc(e.message) +
        '</p><p>Avaa sovellus palvelimen kautta (esim. <code>python3 -m http.server</code>), älä suoraan tiedostona.</p></div>';
    }
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  /* ---------- näkymät ---------- */

  function render() {
    if (view === 'home') $app.innerHTML = homeView();
    else if (view === 'session') $app.innerHTML = sessionView();
    else if (view === 'flash') $app.innerHTML = flashView();
    else if (view === 'list') $app.innerHTML = listView();
    else if (view === 'tips') $app.innerHTML = tipsView();
    window.scrollTo(0, 0);
    afterRender();
  }

  function afterRender() {
    if (view === 'session' && sess) {
      const it = curItem();
      const cur = sess.cur;
      if (it && !cur.played && !cur.fb) {
        cur.played = true;
        if ((it.type === 'mc' && it.dir === 't2fi') || it.type === 'listen' || it.type === 'speak') speak(it.card.target);
      }
      const inp = document.getElementById('ans');
      if (inp && !cur.fb) inp.focus();
    }
  }

  function homeView() {
    const l = L(), d = D(), n = today();
    const st = C.viewStats(S.stats, n);
    const cnt = C.counts(d, S.cards, n);
    const pct = Math.min(100, Math.round(st.todayXp / S.goal * 100));
    const mist = C.mistakeCards(d, S.cards).length;
    const chips = LANGS.map(x => `<button class="chip ${x.id === l.id ? 'on' : ''}" data-a="lang" data-id="${esc(x.id)}">${esc(x.flag || '')} ${esc(x.name)}</button>`).join('');
    return `
      <header class="top"><h1>Kielikoulu</h1><div class="chips">${chips}</div></header>
      <section class="panel stats">
        <div class="stat"><span class="big">🔥 ${st.streak}</span><span class="lbl">päivän putki</span></div>
        <div class="stat"><span class="big">⭐ ${st.xp}</span><span class="lbl">XP yhteensä</span></div>
        <div class="goal"><div class="bar"><div style="width:${pct}%"></div></div>
          <span class="lbl">Päivän tavoite: ${st.todayXp} / ${S.goal} XP</span></div>
      </section>
      <section class="panel counts">
        <div><b>${cnt.fresh}</b><span>uutta</span></div>
        <div><b>${cnt.due}</b><span>kerrattavaa</span></div>
        <div><b>${cnt.learned}</b><span>opittua</span></div>
        <div><b>${cnt.total}</b><span>sanaa</span></div>
      </section>
      <section class="menu">
        <button class="btn primary" data-a="start" data-m="daily">Aloita päivän harjoitus</button>
        <button class="btn" data-a="flash">Kortit ja kertaus</button>
        <button class="btn" data-a="start" data-m="listen">Kuuntele ja puhu</button>
        <button class="btn" data-a="start" data-m="mistakes" ${mist ? '' : 'disabled'}>Omat virheet (${mist})</button>
        <button class="btn" data-a="go" data-v="list">Sanalista</button>
        <button class="btn" data-a="go" data-v="tips">Muistilista</button>
      </section>
      <details class="panel settings"><summary>Asetukset ja varmuuskopio</summary>
        <label>Päivän tavoite
          <select data-a="goal">${[30, 50, 100, 150].map(g => `<option value="${g}" ${g === S.goal ? 'selected' : ''}>${g} XP</option>`).join('')}</select>
        </label>
        <div class="row">
          <button class="btn small" data-a="export">Vie edistyminen</button>
          <label class="btn small">Tuo edistyminen<input type="file" accept="application/json" data-a="import" hidden></label>
          <button class="btn small danger" data-a="reset">Nollaa kieli</button>
        </div>
        <p class="hint">Sisältö luetaan tiedostoista <code>content/*.md</code>. Muokkaa tiedostoa, niin sovellus päivittyy.</p>
      </details>`;
  }

  function curItem() { return sess && sess.items[sess.i]; }

  function sessionView() {
    if (sess.i >= sess.items.length) return summaryView();
    const it = curItem(), cur = sess.cur;
    const pct = Math.round(sess.i / sess.items.length * 100);
    let body = '';
    if (it.type === 'mc') body = mcBody(it, cur);
    else if (it.type === 'type') body = typeBody(it, cur);
    else if (it.type === 'listen') body = listenBody(it, cur);
    else if (it.type === 'speak') body = speakBody(it, cur);
    else if (it.type === 'build') body = buildBody(it, cur);
    return `
      <div class="session">
        <div class="sbar"><button class="x" data-a="quit" aria-label="Lopeta">✕</button>
          <div class="bar"><div style="width:${pct}%"></div></div></div>
        <div class="exercise">${body}</div>
        ${cur.fb ? fbPanel(cur.fb) : ''}
      </div>`;
  }

  function fbPanel(fb) {
    return `<div class="fb ${fb.ok ? 'ok' : 'bad'}">
      <strong>${esc(fb.msg)}</strong>
      ${fb.answer ? `<div class="ans">${esc(fb.answer)}</div>` : ''}
      ${fb.note ? `<div class="note">${esc(fb.note)}</div>` : ''}
      <button class="btn primary" data-a="next" id="nextbtn">Jatka</button></div>`;
  }

  function speakBtn(text, label) {
    return ttsOK ? `<button class="icon" data-a="say" data-t="${esc(text)}" aria-label="Kuuntele">🔊${label ? ' ' + label : ''}</button>` : '';
  }

  function mcBody(it, cur) {
    const fi2t = it.dir === 'fi2t';
    if (!it.opts) it.opts = C.pickOptions(it.card, D(), it.dir);
    const prompt = fi2t ? it.card.fi : it.card.target;
    const opts = it.opts.map((o, i) => {
      let cls = '';
      if (cur.done) cls = o.correct ? 'right' : (i === cur.sel ? 'wrong' : '');
      return `<button class="opt ${cls}" data-a="mc" data-i="${i}" ${cur.done ? 'disabled' : ''}>${esc(o.text)}</button>`;
    }).join('');
    return `<p class="task">${fi2t ? 'Miten sanotaan ' + esc(L().targetName) + '?' : 'Mitä tämä tarkoittaa?'}</p>
      <div class="word">${esc(prompt)} ${fi2t ? '' : speakBtn(it.card.target)}</div>
      <div class="opts">${opts}</div>`;
  }

  function charBtns() {
    return (L().chars || []).map(c => `<button class="ch" data-a="ch" data-c="${esc(c)}" type="button">${esc(c)}</button>`).join('');
  }

  function typeBody(it, cur) {
    const fi2t = it.dir === 'fi2t';
    const prompt = fi2t ? it.card.fi : it.card.target;
    return `<p class="task">${fi2t ? 'Kirjoita ' + esc(L().targetName) : 'Kirjoita suomeksi'}</p>
      <div class="word">${esc(prompt)} ${fi2t ? '' : speakBtn(it.card.target)}</div>
      <input id="ans" class="input" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(cur.value || '')}" ${cur.fb ? 'disabled' : ''}>
      ${fi2t && !cur.fb ? `<div class="chars">${charBtns()}</div>` : ''}
      ${cur.fb ? '' : '<button class="btn primary" data-a="chk">Tarkista</button>'}`;
  }

  function listenBody(it, cur) {
    return `<p class="task">Kuuntele ja kirjoita, mitä kuulit</p>
      <div class="word big-audio"><button class="icon huge" data-a="say" data-t="${esc(it.card.target)}">🔊</button>
        <button class="icon" data-a="slow" data-t="${esc(it.card.target)}">🐢 hitaasti</button></div>
      <input id="ans" class="input" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(cur.value || '')}" ${cur.fb ? 'disabled' : ''}>
      ${cur.fb ? `<p class="meaning">${esc(it.card.fi)}</p>` : `<div class="chars">${charBtns()}</div><button class="btn primary" data-a="chk">Tarkista</button>`}`;
  }

  function speakBody(it, cur) {
    let ctl = '';
    if (!cur.fb) {
      if (sttOK) {
        ctl = `<button class="btn primary" data-a="mic" ${cur.listening ? 'disabled' : ''}>${cur.listening ? 'Kuuntelen...' : '🎤 Sano ääneen'}</button>`;
        if (cur.heard) ctl += `<p class="heard">Kuulin: <b>${esc(cur.heard)}</b></p>`;
        if (cur.err) ctl += `<p class="heard">${esc(cur.err)}</p>`;
        if (cur.heard || cur.err) ctl += `<div class="row"><button class="btn small" data-a="self" data-ok="1">Hyväksy silti</button><button class="btn small" data-a="self" data-ok="0">Harjoittele vielä</button></div>`;
      } else {
        ctl = `<p class="hint">Puheentunnistus ei ole käytössä tässä selaimessa. Sano sana ääneen ja arvioi itse.</p>
          <div class="row"><button class="btn primary" data-a="self" data-ok="1">Sanoin sen oikein</button><button class="btn" data-a="self" data-ok="0">Harjoittele vielä</button></div>`;
      }
    }
    return `<p class="task">Sano ääneen</p>
      <div class="word">${esc(it.card.target)} ${speakBtn(it.card.target)}</div>
      <p class="meaning">${esc(it.card.fi)}</p>${ctl}`;
  }

  function buildBody(it, cur) {
    const s = it.sentence;
    if (!cur.bank) {
      const toks = s.target.split(/\s+/).map((w, i) => ({ id: i, w: w }));
      cur.bank = C.shuffle(toks);
      cur.picked = [];
    }
    const pickedHtml = cur.picked.map(id => `<button class="tok on" data-a="unpick" data-id="${id}" ${cur.fb ? 'disabled' : ''}>${esc(cur.bank.find(t => t.id === id).w)}</button>`).join('');
    const bankHtml = cur.bank.map(t => `<button class="tok ${cur.picked.includes(t.id) ? 'used' : ''}" data-a="pick" data-id="${t.id}" ${cur.fb || cur.picked.includes(t.id) ? 'disabled' : ''}>${esc(t.w)}</button>`).join('');
    return `<p class="task">Rakenna lause ${esc(L().targetName)}</p>
      <div class="word sent">${esc(s.fi)}</div>
      <div class="built">${pickedHtml || '<span class="hint">Napauta sanoja alta</span>'}</div>
      <div class="bank">${bankHtml}</div>
      ${cur.fb ? '' : '<button class="btn primary" data-a="chk" ' + (cur.picked.length ? '' : 'disabled') + '>Tarkista</button>'}`;
  }

  function summaryView() {
    const res = sess.results;
    const ok = res.filter(r => r.correct).length;
    const acc = res.length ? Math.round(ok / res.length * 100) : 0;
    const wrong = res.filter(r => !r.correct);
    const list = wrong.length ? `<h3>Kertaa nämä</h3><ul class="wl">${wrong.map(r => {
      const c = r.item.card, s = r.item.sentence;
      return s ? `<li>${esc(s.fi)}<b>${esc(s.target)}</b></li>` : `<li>${esc(c.fi)}<b>${esc(c.target)}</b></li>`;
    }).join('')}</ul>` : '<p class="hint">Ei virheitä, hienoa!</p>';
    return `<div class="panel summary"><h2>Harjoitus valmis</h2>
      <div class="counts"><div><b>+${sess.xp}</b><span>XP</span></div><div><b>${acc}%</b><span>oikein</span></div><div><b>${res.length}</b><span>tehtävää</span></div></div>
      ${list}<button class="btn primary" data-a="home">Valmis</button></div>`;
  }

  /* ---------- korttikertaus ---------- */

  function flashView() {
    if (!flash || flash.i >= flash.cards.length) {
      return `<div class="panel summary"><h2>${flash && flash.cards.length ? 'Kertaus valmis' : 'Ei kerrattavaa juuri nyt'}</h2>
        <p class="hint">Hyvin tehty. Uusia kortteja ja kertauksia tulee, kun ne erääntyvät.</p>
        <button class="btn primary" data-a="home">Takaisin</button></div>`;
    }
    const c = flash.cards[flash.i];
    const st = S.cards[c.id];
    const fi2t = !st || st.box < 3;
    const front = fi2t ? c.fi : c.target, back = fi2t ? c.target : c.fi;
    const pct = Math.round(flash.i / flash.cards.length * 100);
    return `<div class="session">
      <div class="sbar"><button class="x" data-a="quit" aria-label="Lopeta">✕</button><div class="bar"><div style="width:${pct}%"></div></div></div>
      <div class="exercise"><p class="task">${fi2t ? 'Suomeksi' : esc(L().name)}</p>
        <div class="flash"><div class="word">${esc(front)} ${fi2t ? '' : speakBtn(c.target)}</div>
        ${flash.shown ? `<div class="back">${esc(back)} ${fi2t ? speakBtn(c.target) : ''}</div>${c.note ? `<div class="note">${esc(c.note)}</div>` : ''}` : ''}</div>
        ${flash.shown
          ? `<div class="rate"><button class="btn bad" data-a="rate" data-r="again">Uudestaan</button><button class="btn" data-a="rate" data-r="good">Hyvä</button><button class="btn good" data-a="rate" data-r="easy">Helppo</button></div>`
          : '<button class="btn primary" data-a="reveal">Näytä vastaus</button>'}
      </div></div>`;
  }

  /* ---------- sanalista ja muistilista ---------- */

  function listRows() {
    const d = D(), q = listQuery.trim().toLowerCase();
    const sections = {};
    d.cards.forEach(c => {
      if (q && c.fi.toLowerCase().indexOf(q) < 0 && c.target.toLowerCase().indexOf(q) < 0) return;
      (sections[c.section] = sections[c.section] || []).push(c);
    });
    const names = Object.keys(sections);
    if (!names.length) return '<p class="hint">Ei osumia.</p>';
    return names.map(n => `<h3>${esc(n)}</h3><ul class="wl">${sections[n].map(c => {
      const st = S.cards[c.id];
      const dots = '●'.repeat(st ? st.box : 0) + '○'.repeat(5 - (st ? st.box : 0));
      return `<li data-a="say" data-t="${esc(c.target)}">${c.hard ? '⚠ ' : ''}${esc(c.fi)}<b>${esc(c.target)}</b><i class="dots">${dots}</i></li>`;
    }).join('')}</ul>`).join('');
  }

  function listView() {
    return `<header class="top"><button class="x" data-a="home" aria-label="Takaisin">←</button><h1>Sanalista</h1></header>
      <input class="input" id="q" placeholder="Hae sanaa" value="${esc(listQuery)}">
      <div id="rows">${listRows()}</div>`;
  }

  function tipsView() {
    const tips = D().tips;
    const groups = {};
    tips.forEach(t => { (groups[t.section] = groups[t.section] || []).push(t.text); });
    const html = Object.keys(groups).map(g => `<h3>${esc(g)}</h3><ul class="tips">${groups[g].map(t => `<li>${esc(t)}</li>`).join('')}</ul>`).join('');
    return `<header class="top"><button class="x" data-a="home" aria-label="Takaisin">←</button><h1>Muistilista</h1></header>
      ${html || '<p class="hint">Lisää sanalistaan osio, jonka otsikossa on "virheet" tai "kuvioita".</p>'}`;
  }

  /* ---------- harjoituksen kulku ---------- */

  function startSession(mode) {
    const d = D(), n = today();
    let cards;
    if (mode === 'mistakes') cards = C.shuffle(C.mistakeCards(d, S.cards)).slice(0, 10);
    else cards = C.buildSession(d.cards, S.cards, n, { size: mode === 'listen' ? 8 : 10 });
    const sents = mode === 'daily' ? C.buildSession(d.sentences, S.cards, n, { size: 2, newLimit: 2 }) : [];
    if (!cards.length) return;
    const items = C.assign(cards, sents, S.cards, mode, Math.random, { tts: ttsOK, stt: sttOK });
    sess = { items: items, i: 0, results: [], xp: 0, retried: new Set(), cur: {} };
    view = 'session';
    render();
  }

  function recordResult(it, ok) {
    const id = it.sentence ? it.sentence.id : it.card.id;
    const n = today();
    let xp = 0;
    if (!it.retry) {
      S.cards[id] = C.review(S.cards[id], ok ? 'good' : 'again', n);
      sess.results.push({ item: it, correct: ok });
      xp = ok ? 10 : 0;
      if (!ok && !sess.retried.has(id)) {
        sess.retried.add(id);
        sess.items.push(Object.assign({}, it, { retry: true, opts: null }));
      }
    } else {
      xp = ok ? 5 : 0;
    }
    sess.xp += xp;
    S.stats = C.applyXp(S.stats, xp, n);
    persist();
  }

  function finishAnswer(it, ok, answer, note, msgOverride) {
    recordResult(it, ok);
    const target = it.sentence ? it.sentence.target : it.card.target;
    sess.cur.fb = {
      ok: ok,
      msg: msgOverride || (ok ? 'Oikein!' : 'Ei ihan'),
      answer: ok && !answer ? '' : answer,
      note: note !== undefined ? note : (it.card ? it.card.note : '')
    };
    speak(target);
    render();
  }

  function correctText(it) {
    if (it.dir === 't2fi') return it.card.fiMain;
    return it.card.answers.t[0];
  }

  const H = {
    lang(a) { S.lang = a.dataset.id; persist(); render(); },
    go(a) { view = a.dataset.v; listQuery = ''; render(); },
    home() { view = 'home'; sess = null; flash = null; render(); },
    quit() { view = 'home'; sess = null; flash = null; render(); },
    start(a) { startSession(a.dataset.m); },
    say(a) { speak(a.dataset.t); },
    slow(a) { speak(a.dataset.t, true); },
    ch(a) {
      const inp = document.getElementById('ans');
      if (!inp || inp.disabled) return;
      const pos = inp.selectionStart === null ? inp.value.length : inp.selectionStart;
      inp.value = inp.value.slice(0, pos) + a.dataset.c + inp.value.slice(inp.selectionEnd === null ? pos : inp.selectionEnd);
      inp.focus();
      inp.setSelectionRange(pos + 1, pos + 1);
      sess.cur.value = inp.value;
    },
    next() {
      sess.i++;
      sess.cur = {};
      render();
    },
    mc(a) {
      const it = curItem(), cur = sess.cur;
      if (cur.done) return;
      cur.sel = +a.dataset.i;
      cur.done = true;
      const ok = it.opts[cur.sel].correct;
      finishAnswer(it, ok, ok ? '' : correctText(it));
    },
    chk() {
      const it = curItem(), cur = sess.cur;
      if (cur.fb) return;
      if (it.type === 'build') {
        const built = cur.picked.map(id => cur.bank.find(t => t.id === id).w).join(' ');
        const g = C.grade(built, [it.sentence.target]);
        const ok = g === 'exact' || g === 'loose';
        finishAnswer(it, ok, ok ? '' : it.sentence.target, '');
        return;
      }
      const inp = document.getElementById('ans');
      const v = inp ? inp.value : '';
      cur.value = v;
      const fi2t = it.type === 'listen' || it.dir === 'fi2t';
      const accepted = fi2t ? it.card.answers.t : it.card.answers.fi;
      const g = C.grade(v, accepted, { articles: !!L().articles && fi2t });
      if (g === 'empty') return;
      if (g === 'exact') finishAnswer(it, true, '');
      else if (g === 'loose') finishAnswer(it, true, accepted[0], it.card.note, 'Oikein, huomaa kirjoitusasu');
      else if (g === 'article') finishAnswer(it, false, accepted[0], 'Artikkeli puuttui. Opettele sana aina artikkelin kanssa.');
      else finishAnswer(it, false, fi2t ? accepted[0] : it.card.fiMain);
    },
    pick(a) {
      const cur = sess.cur;
      if (cur.fb) return;
      const id = +a.dataset.id;
      if (!cur.picked.includes(id)) cur.picked.push(id);
      render();
    },
    unpick(a) {
      const cur = sess.cur;
      if (cur.fb) return;
      cur.picked = cur.picked.filter(x => x !== +a.dataset.id);
      render();
    },
    mic() {
      const it = curItem(), cur = sess.cur;
      cur.listening = true; cur.err = ''; cur.heard = '';
      render();
      listenOnce().then(alts => {
        cur.listening = false;
        cur.heard = alts[0];
        if (C.speechMatch(alts, it.card.target)) finishAnswer(it, true, '');
        else render();
      }).catch(e => {
        cur.listening = false;
        cur.err = 'Ei kuulunut selvästi (' + e.message + ')';
        render();
      });
    },
    self(a) {
      const it = curItem();
      if (sess.cur.fb) return;
      finishAnswer(it, a.dataset.ok === '1', a.dataset.ok === '1' ? '' : it.card.target);
    },
    flash() {
      const cards = C.buildSession(D().cards, S.cards, today(), { size: 20, newLimit: 5 });
      flash = { cards: cards, i: 0, shown: false, requeued: new Set() };
      view = 'flash';
      render();
    },
    reveal() {
      flash.shown = true;
      const c = flash.cards[flash.i];
      speak(c.target);
      render();
    },
    rate(a) {
      const c = flash.cards[flash.i];
      const r = a.dataset.r;
      const n = today();
      S.cards[c.id] = C.review(S.cards[c.id], r, n);
      S.stats = C.applyXp(S.stats, r === 'again' ? 0 : 5, n);
      if (r === 'again' && !flash.requeued.has(c.id)) { flash.requeued.add(c.id); flash.cards.push(c); }
      persist();
      flash.i++;
      flash.shown = false;
      render();
    },
    export() {
      const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'kielikoulu-edistyminen.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    reset() {
      if (!window.confirm('Nollataanko ' + L().name + ' -kielen edistyminen?')) return;
      const prefix = L().id + '|';
      Object.keys(S.cards).forEach(k => { if (k.startsWith(prefix)) delete S.cards[k]; });
      persist();
      render();
    }
  };

  /* ---------- tapahtumat ---------- */

  $app.addEventListener('click', e => {
    const a = e.target.closest('[data-a]');
    if (!a || a.disabled || a.tagName === 'SELECT' || a.tagName === 'INPUT') return;
    const h = H[a.dataset.a];
    if (h) h(a, e);
  });

  $app.addEventListener('input', e => {
    if (e.target.id === 'ans' && sess) sess.cur.value = e.target.value;
    if (e.target.id === 'q') {
      listQuery = e.target.value;
      document.getElementById('rows').innerHTML = listRows();
    }
  });

  $app.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.a === 'goal') { S.goal = +t.value; persist(); render(); }
    if (t.dataset.a === 'import' && t.files[0]) {
      t.files[0].text().then(txt => {
        const j = JSON.parse(txt);
        if (!j.cards || !j.stats) throw new Error('Tiedosto ei ole Kielikoulun varmuuskopio');
        S = Object.assign({ goal: 50 }, j);
        persist();
        render();
      }).catch(err => window.alert('Tuonti epäonnistui: ' + err.message));
    }
  });

  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || view !== 'session' || !sess) return;
    if (sess.cur.fb) { H.next(); return; }
    if (document.getElementById('ans')) H.chk();
  });

  init();
})();
