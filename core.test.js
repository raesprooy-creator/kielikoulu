const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../js/core.js');
const root = path.join(__dirname, '..', 'content');
const langs = JSON.parse(fs.readFileSync(path.join(root, 'languages.json'), 'utf8'));
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };

const decks = {};
for (const l of langs) {
  const d = C.parseDeck(fs.readFileSync(path.join(root, l.file), 'utf8'));
  d.cards.forEach(c => { c.id = l.id + '|' + c.fi + '|' + c.target; });
  d.sentences.forEach(s => { s.id = l.id + '|s|' + s.target; });
  decks[l.id] = d;
  t(l.id + ': sisältöä', () => { assert(d.cards.length >= 25, 'kortteja ' + d.cards.length); assert(d.sentences.length >= 5); assert(d.tips.length >= 3); });
  t(l.id + ': yksilölliset id:t', () => assert.strictEqual(new Set(d.cards.map(c => c.id)).size, d.cards.length));
  t(l.id + ': monivalinta tuottaa 4 vaihtoehtoa, yksi oikea', () => {
    for (const c of d.cards) for (const dir of ['fi2t', 't2fi']) {
      const o = C.pickOptions(c, d, dir);
      assert.strictEqual(o.length, 4);
      assert.strictEqual(o.filter(x => x.correct).length, 1);
      assert.strictEqual(new Set(o.map(x => x.text)).size, 4);
    }
  });
  t(l.id + ': oma vastaus hyväksytään', () => {
    for (const c of d.cards) {
      assert.strictEqual(C.grade(c.answers.t[0], c.answers.t, { articles: l.articles }), 'exact', c.target);
      assert.strictEqual(C.grade(c.answers.fi[0], c.answers.fi), 'exact', c.fi);
    }
  });
}

const sa = decks.saksa;
t('saksa: perfektikortit ja (!)', () => {
  assert(sa.cards.some(c => c.target === 'ist gegangen' && c.hard));
  assert(sa.cards.some(c => c.target === 'der Spiegel' && c.hard));
  assert(sa.cards.some(c => c.fi === 'pasta' && c.note === 'monikko'));
  assert(sa.cards.some(c => c.fi === 'jäätelö (ja jää)' && c.fiMain === 'jäätelö'));
});
t('saksa: osiot', () => {
  assert(sa.sentences.some(s => s.target === 'Ich bin gegangen.'));
  assert(sa.tips.some(x => /Spiegel/.test(x.text)));
});
t('grade: diakriitit ja artikkeli', () => {
  assert.strictEqual(C.grade('der spiegel', ['der Spiegel']), 'exact');
  assert.strictEqual(C.grade('kuche', ['Küche']), 'loose');
  assert.strictEqual(C.grade('Spiegel', ['der Spiegel'], { articles: true }), 'article');
  assert.strictEqual(C.grade('das Spiegel', ['der Spiegel'], { articles: true }), 'wrong');
  assert.strictEqual(C.grade('', ['x']), 'empty');
});
t('review: laatikot', () => {
  let s = C.review(null, 'good', 100);
  assert.strictEqual(s.box, 1); assert.strictEqual(s.due, 101);
  s = C.review(s, 'easy', 101); assert.strictEqual(s.box, 3); assert.strictEqual(s.due, 108);
  s = C.review(s, 'again', 108); assert.strictEqual(s.box, 0); assert.strictEqual(s.due, 108);
});
t('speechMatch', () => {
  assert(C.speechMatch(['das Fitnessstudio'], 'das Fitnessstudio'));
  assert(C.speechMatch(['das fitnesstudio'], 'das Fitnessstudio'));
  assert(!C.speechMatch(['das Kino'], 'das Fitnessstudio'));
});
t('buildSession ja assign', () => {
  const store = {};
  const cards = C.buildSession(sa.cards, store, 100, { size: 10 });
  assert.strictEqual(cards.length, 10);
  assert(cards.some(c => c.hard), 'vaikeat ensin');
  const items = C.assign(cards, sa.sentences.slice(0, 2), store, 'daily', Math.random, { tts: true, stt: true });
  assert.strictEqual(items.length, 12);
  assert.strictEqual(items.filter(i => i.type === 'build').length, 2);
  const noTts = C.assign(cards, [], { [cards[0].id]: { box: 3 } }, 'daily', Math.random, { tts: false, stt: false });
  assert(!noTts.some(i => i.type === 'listen' || i.type === 'speak'));
});
t('xp ja putki', () => {
  let s = C.applyXp(C.newStats(), 10, 5);
  s = C.applyXp(s, 10, 6);
  assert.strictEqual(s.streak, 2); assert.strictEqual(s.todayXp, 10); assert.strictEqual(s.xp, 20);
  s = C.applyXp(s, 10, 9);
  assert.strictEqual(s.streak, 1);
  assert.strictEqual(C.viewStats(s, 12).streak, 0);
});
console.log('\n' + n + ' testiä läpi');
