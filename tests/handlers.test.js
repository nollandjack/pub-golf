const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGs } = require('../tools/load-gs');
const { memoryStore } = require('../tools/memory-store');
const { seed } = require('../tools/seed');
const H = loadGs(['Logic.gs', 'Handlers.gs']);
const j = x => JSON.parse(JSON.stringify(x));
const fresh = () => memoryStore(seed());
const get = (store, k) => j(H.handle({ method: 'GET', k }, store, 1000)).state;
const post = (store, k, type, body) => j(H.handle(Object.assign({ method: 'POST', k, type }, body), store, 2000));

test('public sees the board but no private parts', () => {
  const s = get(fresh(), '');
  assert.equal(s.who.role, 'public');
  assert.equal(s.board.length, 4);
  assert.equal(s.tab, undefined); assert.equal(s.queue, undefined); assert.equal(s.admin, undefined);
  assert.deepEqual(Object.keys(s.holes.find(h => h.hole === 2)).sort(), ['area', 'hidden', 'hole', 'kind']);
  assert.deepEqual(s.teams[0].members, ['Ava', 'Ben', 'Cal']);
});

test('staff see hazards and admin sees codes', () => {
  assert.equal(get(fresh(), 'kref').holes.find(h => h.hole === 2).hazard, 'wrong-hand');
  const a = get(fresh(), 'kadmin');
  assert.equal(a.who.role, 'admin');
  assert.ok(a.admin.codes.some(c => c.code === 'kcap1'));
});

test('team and captain links see their own tab only', () => {
  const s = get(fresh(), 'kteam2');
  assert.equal(s.who.team, 2);
  assert.deepEqual(s.tab.members, ['Dee', 'Eli', 'Fay']);
  assert.equal(get(fresh(), 'kcap1').mine.nextHole, 1);
});

test('a revoked code is treated as public', () => {
  const store = fresh();
  store.update('Codes', r => r.code === 'kcap1', { active: false });
  assert.equal(get(store, 'kcap1').who.role, 'public');
});

test('clean_ blocks formulas and caps length', () => {
  assert.equal(H.clean_('=HYPERLINK("x")', 50), 'HYPERLINK("x")');
  assert.equal(H.clean_('  hi  ', 50), 'hi');
  assert.equal(H.clean_('abcdef', 3), 'abc');
});

const scores = (names, sips) => Object.fromEntries(names.map(n => [n, { sips }]));
const T1 = ['Ava', 'Ben', 'Cal'];

test('captain submits, paired captain confirms, score lands on the board', () => {
  const store = fresh();
  assert.equal(post(store, 'kcap1', 'submitCard', { hole: 1, scores: scores(T1, 3) }).ok, true);
  assert.equal(get(store, '').board.find(r => r.team === 1).pending, true);
  assert.equal(get(store, 'kcap3').queue.length, 0);
  assert.equal(get(store, 'kcap1').queue.length, 0);
  const q = get(store, 'kcap2').queue;
  assert.equal(q.length, 1);
  assert.equal(post(store, 'kcap3', 'confirmCard', { cardId: q[0].id }).ok, false);
  assert.equal(post(store, 'kcap2', 'confirmCard', { cardId: q[0].id }).ok, true);
  assert.equal(get(store, '').board.find(r => r.team === 1).byHole[1], 3);
});

test('holes go in order and one pending card at a time', () => {
  const store = fresh();
  assert.match(post(store, 'kcap1', 'submitCard', { hole: 2, scores: scores(T1, 3) }).error, /on hole 1/);
  post(store, 'kcap1', 'submitCard', { hole: 1, scores: scores(T1, 3) });
  assert.match(post(store, 'kcap1', 'submitCard', { hole: 1, scores: scores(T1, 3) }).error, /already waiting/);
  assert.match(post(store, 'kteam1', 'submitCard', { hole: 1, scores: scores(T1, 3) }).error, /Only captains/);
});

test('bad scores are refused', () => {
  const store = fresh();
  assert.match(post(store, 'kcap1', 'submitCard', { hole: 1, scores: { Ava: { sips: 3 } } }).error, /Missing a score for Ben/);
  assert.match(post(store, 'kcap1', 'submitCard', { hole: 1, scores: scores(T1, 0) }).error, /whole number/);
});

test('sending back needs a note and lets the captain resubmit', () => {
  const store = fresh();
  post(store, 'kcap1', 'submitCard', { hole: 1, scores: scores(T1, 3) });
  const id = get(store, 'kref').queue[0].id;
  assert.match(post(store, 'kref', 'returnCard', { cardId: id }).error, /Say why/);
  assert.equal(post(store, 'kref', 'returnCard', { cardId: id, note: 'Ben spilled' }).ok, true);
  assert.equal(get(store, 'kcap1').mine.cards[0].note, 'Ben spilled');
  assert.equal(post(store, 'kcap1', 'submitCard', { hole: 1, scores: scores(T1, 4) }).ok, true);
});

test('admin can override or enter a card for a team', () => {
  const store = fresh();
  assert.equal(post(store, 'kadmin', 'overrideCard', { team: 1, hole: 1, scores: scores(T1, 5), reason: 'Phone died' }).ok, true);
  assert.equal(get(store, '').board.find(r => r.team === 1).byHole[1], 5);
  assert.match(post(store, 'kcap2', 'overrideCard', { team: 1, hole: 1, scores: scores(T1, 1), reason: 'x' }).error, /Only Jack/);
});

test('captains can challenge another team once per hole', () => {
  const store = fresh();
  post(store, 'kadmin', 'overrideCard', { team: 1, hole: 1, scores: scores(T1, 2), reason: 'test' });
  assert.match(post(store, 'kcap1', 'challenge', { team: 1, hole: 1, reason: 'x' }).error, /own team/);
  assert.equal(post(store, 'kcap3', 'challenge', { team: 1, hole: 1, reason: 'No way' }).ok, true);
  assert.match(post(store, 'kcap3', 'challenge', { team: 1, hole: 1, reason: 'Again' }).error, /already/);
  const id = get(store, 'kadmin').admin.challenges[0].id;
  assert.equal(post(store, 'kadmin', 'resolveChallenge', { id, outcome: 'dismissed' }).ok, true);
});

test('captain renames their team', () => {
  const store = fresh();
  assert.equal(post(store, 'kcap2', 'renameTeam', { name: 'The Sippers' }).ok, true);
  assert.equal(get(store, '').teams.find(t => t.id === 2).name, 'The Sippers');
  assert.match(post(store, 'kcap2', 'renameTeam', { name: ' ' }).error, /Give the team a name/);
});

test('inherited object properties are not actions', () => {
  assert.equal(post(fresh(), '', 'toString', {}).ok, false);
});

test('ref enters race times and pokies, board applies both', () => {
  const store = fresh();
  const results = [1, 2, 3, 4].map(team => ({ team, ms: 10000 + team * 1000 }));
  assert.match(post(store, 'kcap1', 'raceResult', { results }).error, /Only refs/);
  assert.equal(post(store, 'kref', 'raceResult', { results }).ok, true);
  assert.equal(post(store, 'kref', 'pokiesResult', { results: [1, 2, 3, 4].map(team => ({ team, cents: team === 3 ? 6000 : 1000 })) }).ok, true);
  const b = get(store, '').board;
  // ladder -2, 0, 2, 4 by time, then pokies winner (team 3) takes 3 off
  assert.equal(b.find(r => r.team === 1).byHole[3], -2);
  assert.equal(b.find(r => r.team === 3).byHole[3], 2 - 3);
  assert.match(post(store, 'kref', 'raceResult', { results: [{ team: 9, ms: 5 }] }).error, /Unknown team/);
});

test('race result accepts a DNF with no time and refuses a non-DNF row with no time', () => {
  const store = fresh();
  assert.equal(post(store, 'kref', 'raceResult', { results: [{ team: 1, ms: 5000 }, { team: 2, dnf: true }] }).ok, true);
  assert.deepEqual(j(store.tables.Race), [{ team: 1, ms: 5000, dnf: false }, { team: 2, ms: '', dnf: true }]);
  const b = get(store, '').board;
  assert.equal(b.find(r => r.team === 1).byHole[3], -2);
  assert.equal(b.find(r => r.team === 2).byHole[3], 15);
  assert.match(post(store, 'kref', 'raceResult', { results: [{ team: 1 }] }).error, /whole and not negative/);
  assert.match(post(store, 'kref', 'raceResult', { results: [{ team: 1, ms: '' }] }).error, /whole and not negative/);
});

test('state exposes the new settings and queue items carry the drink, not par', () => {
  const store = fresh();
  const s = get(store, '');
  assert.deepEqual(s.settings, { missedExtra: 5, raceFirst: -2, raceStep: 2, raceDnf: 15, pokiesBonus: 3 });
  assert.equal('toPar' in s.board[0], false);
  post(store, 'kcap1', 'submitCard', { hole: 1, scores: { Ava: { sips: 1 }, Ben: { sips: 2 }, Cal: { sips: 4 } } });
  const q = get(store, 'kcap2').queue[0];
  assert.equal('par' in q, false);
  assert.equal(q.drink, 'Premix');
});

test('state settings fall back to the defaults when the Settings rows are missing or bad', () => {
  const store = fresh();
  store.replace('Settings', [{ key: 'raceDnf', value: 'abc' }, { key: 'pokiesBonus', value: '' }]);
  const defaults = { missedExtra: 5, raceFirst: -2, raceStep: 2, raceDnf: 15, pokiesBonus: 3 };
  assert.deepEqual(get(store, '').settings, defaults);
  store.replace('Settings', []);
  assert.deepEqual(get(store, '').settings, defaults);
});

test('state settings match the board for a string setting', () => {
  const store = fresh();
  store.replace('Settings', [{ key: 'raceDnf', value: '+3' }]);
  assert.equal(get(store, '').settings.raceDnf, 3);
  store.replace('Settings', [{ key: 'raceDnf', value: 'abc' }]);
  assert.equal(get(store, '').settings.raceDnf, 15);
});

test('a missed player costs the worst real score on the hole plus 5', () => {
  const store = fresh();
  post(store, 'kcap1', 'submitCard', { hole: 1, scores: { Ava: { sips: 3 }, Ben: { sips: 4 }, Cal: { missed: true } } });
  post(store, 'kcap2', 'confirmCard', { cardId: get(store, 'kcap2').queue[0].id });
  // worst real score is 4, Cal scores 9, average (3 + 4 + 9) / 3
  assert.equal(get(store, '').board.find(r => r.team === 1).byHole[1], 5.33);
});

test('team tab adds, splits and deletes within the team', () => {
  const store = fresh();
  assert.equal(post(store, 'kteam1', 'tabAdd', { payer: 'Ava', venue: 'Royal Hotel', item: 'Espresso martinis', cents: 6000, forWho: [] }).ok, true);
  assert.equal(post(store, 'kcap1', 'tabAdd', { payer: 'Ben', venue: 'Uber', item: 'To Surry Hills', cents: 3000, forWho: ['Ben', 'Cal'] }).ok, true);
  const tab = get(store, 'kteam1').tab;
  assert.equal(tab.entries.length, 2);
  assert.deepEqual(tab.settle.balances, { Ava: 4000, Ben: -500, Cal: -3500 });
  assert.match(post(store, 'kteam1', 'tabAdd', { payer: 'Dee', venue: 'x', item: 'y', cents: 100, forWho: [] }).error, /not on your team/);
  assert.match(post(store, 'kteam2', 'tabDelete', { id: tab.entries[0].id }).error, /not found/);
  assert.equal(post(store, 'kteam1', 'tabDelete', { id: tab.entries[0].id }).ok, true);
  assert.equal(get(store, 'kteam1').tab.entries.length, 1);
  assert.equal(get(store, 'kteam2').tab.entries.length, 0);
});

test('tab split ignores repeated names in forWho', () => {
  const store = fresh();
  assert.equal(post(store, 'kteam1', 'tabAdd', { payer: 'Ava', venue: 'Pub', item: 'Round', cents: 3000, forWho: ['Ben', 'Ben'] }).ok, true);
  assert.deepEqual(get(store, 'kteam1').tab.settle.balances, { Ava: 3000, Ben: -3000, Cal: 0 });
});

test('admin proposes then saves teams', () => {
  const store = fresh();
  const out = post(store, 'kadmin', 'proposeTeams', { teamCount: 3, seed: 4 });
  assert.equal(out.result.length, 3);
  const flat = out.result.flat();
  assert.equal(flat.length, 12);
  assert.equal(out.result.findIndex(t => t.includes('Ava')), out.result.findIndex(t => t.includes('Ben')));
  const teams = out.result.map((members, i) => ({ name: 'T' + (i + 1), captain: members[0], members }));
  assert.equal(post(store, 'kadmin', 'saveTeams', { teams }).ok, true);
  const s = get(store, '');
  assert.equal(s.teams.length, 3);
  assert.deepEqual(s.teams[0].members.slice().sort(), teams[0].members.slice().sort());
  assert.match(post(store, 'kadmin', 'saveTeams', { teams: [{ name: 'X', captain: 'Zed', members: ['Ava'] }] }).error, /captain/);
});

test('proposeTeams refuses a team count that is not a whole number', () => {
  assert.match(post(fresh(), 'kadmin', 'proposeTeams', { teamCount: 2.5, seed: 4 }).error, /whole number/);
});

test('admin makes and revokes codes', () => {
  const store = fresh();
  store.replace('Codes', [{ code: 'kadmin', role: 'admin', team: '', person: 'Jack', active: true }]);
  assert.equal(post(store, 'kadmin', 'makeCodes', {}).ok, true);
  const codes = get(store, 'kadmin').admin.codes.filter(c => c.active);
  assert.equal(codes.filter(c => c.role === 'captain').length, 4);
  assert.equal(codes.filter(c => c.role === 'team').length, 4);
  assert.equal(codes.filter(c => c.role === 'ref').length, 1);
  post(store, 'kadmin', 'makeCodes', {});
  assert.equal(get(store, 'kadmin').admin.codes.filter(c => c.active).length, codes.length);
  const cap = codes.find(c => c.role === 'captain');
  assert.equal(post(store, 'kadmin', 'revokeCode', { code: cap.code }).ok, true);
  assert.equal(get(store, cap.code).who.role, 'public');
  assert.match(post(store, 'kadmin', 'revokeCode', { code: 'kadmin' }).error, /admin/);
});

test('admin sets a player photo and it shows as a face', () => {
  const store = fresh();
  assert.equal(post(store, 'kadmin', 'setPersonPhoto', { name: 'Ava', photo: 'AAAA' }).ok, true);
  assert.match(get(store, '').faces.Ava, /^data:image\/jpeg/);
  assert.match(post(store, 'kadmin', 'setPersonPhoto', { name: 'Nobody', photo: 'AAAA' }).error, /not on the list/);
});

test('admin sets the tie-break order', () => {
  const store = fresh();
  assert.equal(post(store, 'kadmin', 'tiebreak', { order: [3, 1] }).ok, true);
  assert.deepEqual(get(store, 'kadmin').admin.settings.tiebreakOrder, [3, 1]);
  assert.match(post(store, 'kcap1', 'tiebreak', { order: [1] }).error, /Only Jack/);
});

test('saving teams with a new captain makes one active captain code for the new captain', () => {
  const store = fresh();
  const teams = [
    { name: 'Team 1', captain: 'Ben', members: ['Ava', 'Ben', 'Cal'] },
    { name: 'Team 2', captain: 'Dee', members: ['Dee', 'Eli', 'Fay'] },
    { name: 'Team 3', captain: 'Gus', members: ['Gus', 'Hal', 'Ivy'] },
    { name: 'Team 4', captain: 'Jo', members: ['Jo', 'Kit', 'Lou'] }
  ];
  assert.equal(post(store, 'kadmin', 'saveTeams', { teams }).ok, true);
  assert.equal(post(store, 'kadmin', 'makeCodes', {}).ok, true);
  const caps = get(store, 'kadmin').admin.codes.filter(c => c.active && c.role === 'captain' && c.team === 1);
  assert.equal(caps.length, 1);
  assert.equal(caps[0].person, 'Ben');
  assert.equal(get(store, 'kcap1').who.role, 'public');
});

test('saving teams switches off old team and captain links until codes are made again', () => {
  const store = fresh();
  const teams = [1, 2, 3, 4].map(i => ({ name: 'Team ' + i, captain: ['Ava', 'Dee', 'Gus', 'Jo'][i - 1], members: [['Ava', 'Ben', 'Cal'], ['Dee', 'Eli', 'Fay'], ['Gus', 'Hal', 'Ivy'], ['Jo', 'Kit', 'Lou']][i - 1] }));
  assert.equal(post(store, 'kadmin', 'saveTeams', { teams }).ok, true);
  assert.equal(get(store, 'kteam1').who.role, 'public');
  assert.equal(get(store, 'kcap1').who.role, 'public');
  assert.equal(post(store, 'kadmin', 'makeCodes', {}).ok, true);
  const active = get(store, 'kadmin').admin.codes.filter(c => c.active);
  assert.equal(active.filter(c => c.role === 'team').length, 4);
  assert.equal(active.filter(c => c.role === 'captain').length, 4);
});

test('an empty race or pokies list is refused', () => {
  const store = fresh();
  assert.equal(post(store, 'kref', 'raceResult', { results: [] }).error, 'Enter at least one team');
  assert.equal(post(store, 'kref', 'pokiesResult', {}).error, 'Enter at least one team');
});

test('a team with no members gets a clear error', () => {
  const store = fresh();
  assert.equal(post(store, 'kadmin', 'saveTeams', { teams: [{ name: 'X', captain: 'Ava' }] }).error, 'Every team needs at least one player');
});

test('a Sheet that returns every value as text still works', () => {
  const seedData = seed();
  const str = v => (v === '' || v == null ? v : String(v));
  const asText = {};
  Object.keys(seedData).forEach(t => {
    asText[t] = seedData[t].map(r => {
      const o = {};
      Object.keys(r).forEach(k => { o[k] = typeof r[k] === 'boolean' ? (r[k] ? 'TRUE' : 'FALSE') : str(r[k]); });
      return o;
    });
  });
  const store = memoryStore(asText);
  const cap = get(store, 'kcap1');
  assert.equal(cap.who.role, 'captain');
  assert.equal(cap.who.team, 1);
  assert.equal(cap.mine.nextHole, 1);
  assert.equal(post(store, 'kcap1', 'submitCard', { hole: 1, scores: scores(T1, 3) }).ok, true);
  const q = get(store, 'kcap2').queue;
  assert.equal(q.length, 1);
  assert.equal(post(store, 'kcap2', 'confirmCard', { cardId: q[0].id }).ok, true);
  assert.equal(get(store, '').board.find(r => r.team === 1).byHole[1], 3);
  assert.equal(post(store, 'kref', 'pokiesResult', { results: [{ team: '1', cents: '500' }] }).ok, true);
  // dnf comes back from a Sheet as the text TRUE or FALSE
  store.replace('Race', [{ team: '1', ms: '5000', dnf: 'FALSE' }, { team: '2', ms: '', dnf: 'TRUE' }]);
  const b = get(store, '').board;
  assert.equal(b.find(r => r.team === 1).byHole[3], -2 - 3);
  assert.equal(b.find(r => r.team === 2).byHole[3], 15);
});

const SECRET = ['Royal Hotel', 'Espresso martini', 'wrong-hand', 'Coach and Horses', 'Guinness', 'Fireball', 'Beresford', '151.2412', '-33.9146'];

test('before any reveal, players see hole 1 only and nothing about the rest', () => {
  for (const k of ['', 'kteam1', 'kcap1']) {
    const s = get(fresh(), k);
    assert.equal(s.revealed, 1);
    const h1 = s.holes.find(h => h.hole === 1);
    assert.equal(h1.name, 'The house'); assert.equal(h1.hidden, false);
    const text = JSON.stringify(s.holes.filter(h => h.hole > 1));
    SECRET.forEach(w => assert.ok(!text.includes(w), k + ' can see ' + w));
    assert.ok(s.holes.filter(h => h.hole > 1).every(h => h.hidden && !h.name && !h.drink && !h.hazard && h.lat === undefined));
  }
});

test('hidden holes get a shaded area that does not sit on the pub and stays put', () => {
  const a = get(fresh(), '').holes.find(h => h.hole === 2).area;
  const b = get(fresh(), '').holes.find(h => h.hole === 2).area;
  assert.deepEqual(a, b);
  const dy = (a.lat - -33.9146) * 111320, dx = (a.lng - 151.2412) * 111320 * Math.cos(-33.9146 * Math.PI / 180);
  const off = Math.hypot(dx, dy);
  assert.ok(off > 100 && off < a.radius, 'offset ' + off);
  assert.equal(get(fresh(), '').holes.find(h => h.hole === 1).area, undefined);
});

test('refs and Jack see every hole in full, marked hidden or showing', () => {
  const s = get(fresh(), 'kref');
  assert.equal(s.holes.find(h => h.hole === 2).name, 'Royal Hotel');
  assert.equal(s.holes.find(h => h.hole === 2).hidden, true);
  assert.equal(s.holes.find(h => h.hole === 1).hidden, false);
});

test('a ref reveals the next hole for everyone at once, hazard and all', () => {
  const store = fresh();
  const r = post(store, 'kref', 'revealNext', { from: 1 });
  assert.equal(r.ok, true); assert.equal(r.result, 2);
  for (const k of ['', 'kcap3']) {
    const h = get(store, k).holes.find(x => x.hole === 2);
    assert.equal(h.name, 'Royal Hotel'); assert.equal(h.drink, 'Espresso martini'); assert.equal(h.hazard, 'wrong-hand'); assert.equal(h.hidden, false);
    assert.equal(get(store, k).holes.find(x => x.hole === 3).name, undefined);
  }
});

test('two refs pressing at once only reveal one hole', () => {
  const store = fresh();
  assert.equal(post(store, 'kref', 'revealNext', { from: 1 }).ok, true);
  assert.match(post(store, 'kadmin', 'revealNext', { from: 1 }).error, /Hole 2 is the latest/);
  assert.equal(get(store, '').revealed, 2);
});

test('only refs and Jack can reveal or hide', () => {
  const store = fresh();
  ['', 'kteam1', 'kcap1'].forEach(k => assert.equal(post(store, k, 'revealNext', { from: 1 }).ok, false));
  assert.equal(get(store, '').revealed, 1);
});

test('hide undoes a reveal but never hides hole 1, and reveal stops at the last hole', () => {
  const store = fresh();
  assert.match(post(store, 'kref', 'hideLast', { from: 1 }).error, /Hole 1 always shows/);
  for (let i = 1; i < 7; i++) assert.equal(post(store, 'kref', 'revealNext', { from: i }).ok, true);
  assert.match(post(store, 'kref', 'revealNext', { from: 7 }).error, /already revealed/);
  assert.equal(post(store, 'kadmin', 'hideLast', { from: 7 }).result, 6);
  assert.equal(get(store, '').holes.find(h => h.hole === 7).name, undefined);
});

test('captains cannot enter scores for a hole that is not showing yet', () => {
  const store = fresh();
  post(store, 'kadmin', 'overrideCard', { team: 1, hole: 1, reason: 'test', scores: scores(T1, 3) });
  assert.equal(get(store, 'kcap1').mine.nextHole, 2);
  assert.match(post(store, 'kcap1', 'submitCard', { hole: 2, scores: scores(T1, 3) }).error, /not been revealed/);
  post(store, 'kref', 'revealNext', { from: 1 });
  assert.equal(post(store, 'kcap1', 'submitCard', { hole: 2, scores: scores(T1, 3) }).ok, true);
});
