import { el, toast } from './ui.js';

// Ref dashboard. The shared Reveal button, every team's scores, and the full course with what is showing.
export function render(root, s, ctx) {
  const last = s.holes.length ? s.holes[s.holes.length - 1].hole : 1;
  const now = s.revealed;
  const next = s.holes.find(h => h.hole === now + 1);

  root.append(el('h2', null, 'Reveal'));
  const rc = el('div', 'card');
  rc.append(el('p', 'big', 'Hole ' + now + ' of ' + last));
  rc.append(el('p', 'sub', 'Everyone can see holes 1 to ' + now + '. The next press shows the next pub, drink, rules and hazard to every phone at once.'));
  const row = el('div', 'row');
  if (next) {
    const go = el('button', 'btn', 'Reveal hole ' + next.hole + ', ' + next.name);
    go.onclick = async () => {
      if (!confirm('Show hole ' + next.hole + ' (' + next.name + ') to everyone now?')) return;
      go.disabled = true;
      if (await ctx.act('revealNext', { from: now })) toast('Hole ' + next.hole + ' is showing');
      ctx.draw();
    };
    row.append(go);
  } else {
    row.append(el('p', null, 'Every hole is showing.'));
  }
  if (now > 1) {
    const undo = el('button', 'btn ghost', 'Hide hole ' + now + ' again');
    undo.onclick = async () => {
      if (!confirm('Hide hole ' + now + ' again? Use this only if it was pressed by mistake.')) return;
      undo.disabled = true;
      if (await ctx.act('hideLast', { from: now })) toast('Hole ' + now + ' is hidden again');
      ctx.draw();
    };
    row.append(undo);
  }
  rc.append(row);
  root.append(rc);

  root.append(el('h2', null, 'Teams'));
  const table = el('table');
  const head = el('tr');
  ['', 'Team', 'Total', 'Thru', 'Next', ''].forEach((t, i) => head.append(el('th', i >= 2 && i <= 4 ? 'num' : null, t)));
  table.append(head);
  s.board.forEach(r => {
    const tr = el('tr');
    tr.append(el('td', null, (r.tied ? 'T' : '') + r.rank));
    tr.append(el('td', null, r.name));
    tr.append(el('td', 'num', String(r.total)));
    tr.append(el('td', 'num', r.done ? 'F' : String(r.played)));
    tr.append(el('td', 'num', r.nextHole == null ? '' : String(r.nextHole)));
    tr.append(el('td', r.pending ? 'flag' : 'sub', r.pending ? 'Card waiting' : (r.nextHole != null && r.nextHole > now ? 'Ready for the next reveal' : '')));
    table.append(tr);
  });
  const wrap = el('div', 'card scroll'); wrap.append(table); root.append(wrap);
  const waiting = (s.queue || []).length;
  if (waiting) root.append(el('p', 'flag', waiting + ' card' + (waiting === 1 ? '' : 's') + ' waiting in Confirm.'));

  root.append(el('h2', null, 'Course'));
  s.holes.forEach(h => {
    const c = el('div', 'card');
    c.append(el('h3', null, h.hole + '. ' + h.name + (h.hidden ? ' (hidden)' : ' (showing)')));
    c.append(el('p', null, h.drink || 'Drink not set'));
    if (h.hazard) c.append(el('p', 'flag', 'Hazard: ' + h.hazard));
    if (h.lat == null || h.lng == null) c.append(el('p', 'sub', 'No map location yet, so players get no shaded area or directions for this one.'));
    root.append(c);
  });
}
