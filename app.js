'use strict';
{
// berean2.github.io 주소를 다른 앱과 같이 쓰므로 저장 이름에 앱 이름을 붙인다.
const K = 'my-planner:';
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(K + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(K + k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { localStorage.removeItem(K + k); }
};
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const p2 = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const hm = d => p2(d.getHours()) + ':' + p2(d.getMinutes());
const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const add = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const mon = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
const WD = '일월화수목금토';
const label = d => `${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`;
const TODO_BACK = 90, TODO_AHEAD = 400;

let conn = store.get('conn');            // {url, key}
let items = new Map();                   // id|start → 일정. 시작 시각까지 있어야 반복 일정이 구분된다.
let view = mon(new Date(), 0), sel = ymd(new Date());
let gen = 0, loaded = {}, savedAt = 0;   // gen: 그사이 저장한 것이 있으면 늦게 온 옛 목록을 버린다.

/* ---------- 구글 캘린더 연결 ---------- */
const MSG = {
  bad_key: '비밀 키가 맞지 않아요. 연결 코드를 다시 복사해 붙여 넣고 새로 배포해 주세요.',
  not_found: '구글 캘린더에서 이미 바뀌었거나 지워진 일정이에요. 새로 불러올게요.',
  offline: '인터넷에 연결되어 있지 않아요.',
  network: '구글에 연결하지 못했어요. 잠시 후 다시 해 주세요.',
  not_json: '구글이 요청을 받아 주지 않았어요. 배포할 때 액세스 권한을 "모든 사용자"로 골랐는지 확인해 주세요.'
};
const why = e => MSG[e.message] || '문제가 생겼어요: ' + e.message;

async function call(action, args, c = conn) {
  if (navigator.onLine === false) throw new Error('offline');
  let text;
  try {
    // 머리글을 따로 붙이면 브라우저가 사전 요청을 보내고 Apps Script는 그것을 처리하지 못한다.
    const res = await fetch(c.url, { method: 'POST', body: JSON.stringify({ ...args, action, key: c.key }), signal: AbortSignal.timeout(45000) });
    text = await res.text();
  } catch { throw new Error('network'); }
  let out;
  try { out = JSON.parse(text); } catch { throw new Error('not_json'); }
  if (!out.ok) throw new Error(out.error || 'network');
  return out.data;
}

const keyOf = e => e.id + '|' + e.start;
const first = e => e.allDay ? pd(e.start) : new Date(e.start);
const last = e => { const a = first(e), b = e.allDay ? add(pd(e.end), -1) : new Date(e.end - 1); return b < a ? a : b; };
const overlaps = (e, from, to) => ymd(first(e)) < to && ymd(last(e)) >= from;

function keep() {
  const from = ymd(mon(new Date(), -4)), to = ymd(mon(new Date(), 15));
  store.set('items', { at: savedAt, list: [...items.values()].filter(e => overlaps(e, from, to)) });
}
let running = null;
async function load(force) {
  if (!conn) return;
  const m = ymd(view);
  if (!force && Date.now() - (loaded[m] || 0) < 60000) return;
  if (running === m && !force) return;
  running = m;
  const g = gen, c = conn, now = new Date();
  const r = { from: ymd(add(mon(view, -1), -7)), to: ymd(add(mon(view, 2), 7)), todoFrom: ymd(add(now, -TODO_BACK)), todoTo: ymd(add(now, TODO_AHEAD)) };
  if (!savedAt) status('일정을 불러오는 중…');
  try {
    const data = await call('load', r);
    if (c !== conn) return;
    if (g !== gen) return load(true);
    for (const [k, e] of items) if (overlaps(e, r.from, r.to) || (e.todo && overlaps(e, r.todoFrom, r.todoTo))) items.delete(k);
    for (const e of [...data.events, ...data.todos]) items.set(keyOf(e), e);
    loaded[m] = savedAt = Date.now();
    status(''); keep(); draw();
  } catch (e) {
    if (c !== conn) return;
    const t = new Date(savedAt);
    status(why(e) + (savedAt ? ` ${label(t)} ${hm(t)}에 받은 일정을 보여 드려요.` : ''));
  } finally { if (running === m) running = null; }
}
function status(t) { $('status').textContent = t; }

/* ---------- 화면 ---------- */
const byTime = (a, b) => b.allDay - a.allDay || first(a) - first(b) || a.name.localeCompare(b.name, 'ko');
const on = d => { const k = ymd(d); return [...items.values()].filter(e => overlaps(e, k, ymd(add(d, 1)))).sort(byTime); };
const nameOf = e => e.name || '(제목 없음)';

function drawGrid() {
  $('month').textContent = `${view.getFullYear()}년 ${view.getMonth() + 1}월`;
  const g0 = add(view, -view.getDay()), today = ymd(new Date());
  const weeks = Math.ceil((view.getDay() + add(mon(view, 1), -1).getDate()) / 7);
  let h = '';
  for (let w = 0; w < weeks; w++) {
    h += '<div class="wk">';
    for (let i = 0; i < 7; i++) {
      const d = add(g0, w * 7 + i), k = ymd(d), list = on(d), show = list.length > 3 ? 2 : 3;
      const cls = ['d', i === 0 && 'su', i === 6 && 'sa', d.getMonth() !== view.getMonth() && 'o', k === today && 't', k === sel && 'sel'].filter(Boolean).join(' ');
      h += `<button class="${cls}" data-d="${k}" aria-pressed="${k === sel}" aria-label="${label(d)}, ${list.length}개"><span class="n">${d.getDate()}</span>`
        + list.slice(0, show).map(e => `<span class="c${e.todo ? ' td' : ''}${e.done ? ' dn' : ''}">${esc(nameOf(e))}</span>`).join('')
        + (list.length > show ? `<span class="m">+${list.length - show}</span>` : '') + '</button>';
    }
    h += '</div>';
  }
  $('grid').innerHTML = h;
}
// 구글 캘린더 메모에는 HTML이 섞여 있을 수 있어서 글자만 꺼낸다.
function plain(s) {
  if (!/<[a-z/]/i.test(s)) return s;
  return new DOMParser().parseFromString(s.replace(/<br\s*\/?>|<\/(p|div|li)>/gi, '\n'), 'text/html').body.textContent.trim();
}
function row(e, dated) {
  const a = first(e), b = last(e), k = esc(keyOf(e));
  let when = dated ? label(a) + (ymd(a) !== ymd(b) ? ' ~ ' + label(b) : '') : '';
  if (e.todo && !e.allDay) when += (when ? ' ' : '') + hm(a);
  const sub = [when, e.place, plain(e.desc).split('\n')[0].slice(0, 80)].filter(Boolean).map(esc).join(' · ');
  const lead = e.todo
    ? `<button class="ck${e.done ? ' on' : ''}" data-ck="${k}" aria-pressed="${e.done}" aria-label="${esc(nameOf(e))} 완료"><span><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span></button>`
    : `<span class="tm">${e.allDay ? '종일' : hm(a)}</span>`;
  return `<li class="it${e.done ? ' x' : ''}">${lead}<button class="bd" data-ed="${k}"><b>${esc(nameOf(e))}</b>${sub ? `<small>${sub}</small>` : ''}</button></li>`;
}
function drawDay() {
  const d = pd(sel), list = on(d);
  $('dayT').textContent = label(d) + (sel === ymd(new Date()) ? ' 오늘' : '');
  $('dayL').innerHTML = list.map(e => row(e)).join('') || `<li class="empty">${savedAt ? '일정이 없어요.' : ''}</li>`;
}
function drawTodo() {
  const t0 = ymd(new Date()), t7 = ymd(add(new Date(), 7));
  const from = ymd(add(new Date(), -TODO_BACK)), to = ymd(add(new Date(), TODO_AHEAD));
  const all = [...items.values()].filter(e => e.todo && overlaps(e, from, to)).sort((a, b) => first(a) - first(b));
  const open = all.filter(e => !e.done), done = all.filter(e => e.done).reverse();
  const S = e => ymd(first(e)), E = e => ymd(last(e));
  const groups = [
    ['기한 지남', open.filter(e => E(e) < t0), 'late'],
    ['오늘', open.filter(e => S(e) <= t0 && E(e) >= t0)],
    ['7일 안에', open.filter(e => S(e) > t0 && S(e) <= t7)],
    ['그 이후', open.filter(e => S(e) > t7)]
  ].filter(g => g[1].length);
  const wasOpen = $('todoL').querySelector('details')?.open;
  $('todoL').innerHTML = (groups.map(([t, l, c]) => `<h3 class="${c || ''}">${t} ${l.length}</h3><ul>${l.map(e => row(e, true)).join('')}</ul>`).join('')
    || `<p class="empty">${savedAt ? '남은 할 일이 없어요.' : ''}</p>`)
    + (done.length ? `<details${wasOpen ? ' open' : ''}><summary>완료한 할 일 ${done.length}</summary><ul>${done.map(e => row(e, true)).join('')}</ul></details>` : '');
  const n = groups.filter(g => g[0] === '오늘' || g[0] === '기한 지남').reduce((s, g) => s + g[1].length, 0);
  $('cnt').textContent = n || '';
}
function draw() { drawGrid(); drawDay(); drawTodo(); }
function tab(t) {
  $('app').dataset.tab = document.body.dataset.tab = t;
  document.querySelectorAll('nav button').forEach(b => { b.classList.toggle('on', b.dataset.tab === t); b.setAttribute('aria-current', b.dataset.tab === t); });
  scrollTo(0, 0);
}
function go(d) { view = mon(d, 0); draw(); load(); }
let tt;
function toast(m) { $('toast').textContent = m; $('toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('toast').classList.remove('on'), 3500); }

/* ---------- 만들기와 고치기 ---------- */
let cur = null, kind = 'ev', orig = null, gap = 0;
const stampOf = () => ({ s: new Date($('fS').value + 'T' + ($('fA').checked ? '00:00' : $('fSt').value)), e: new Date($('fE').value + 'T' + ($('fA').checked ? '00:00' : $('fEt').value)) });
const setEnd = d => { $('fE').value = ymd(d); if (!$('fA').checked) $('fEt').value = hm(d); };
function setKind(k) {
  kind = k;
  document.querySelectorAll('#seg button').forEach(b => { b.classList.toggle('on', b.dataset.k === k); b.setAttribute('aria-pressed', b.dataset.k === k); });
  if (!cur) { $('fA').checked = k === 'td'; allDay(); }
  $('eNote').textContent = cur?.repeat ? '반복 일정이에요. 고치거나 지우면 이 날짜 것만 바뀌어요.' : k === 'td' && !cur ? '1주 전과 1일 전에 구글 캘린더 알림이 와요.' : '';
}
function allDay() { $('fSt').hidden = $('fEt').hidden = $('fA').checked; gap = stampOf().e - stampOf().s; }
function openEdit(e, k) {
  cur = e || null;
  const base = new Date(), a = e ? first(e) : pd(sel);
  if (!e) a.setHours(Math.min(base.getHours() + 1, 22));
  const b = e ? (e.allDay ? last(e) : new Date(e.end)) : new Date(a.getTime() + 3600000);
  $('eT').textContent = e ? (e.todo ? '할 일 고치기' : '일정 고치기') : '새로 만들기';
  $('seg').hidden = !!e;
  $('fN').value = e ? e.name : ''; $('fP').value = e ? e.place : ''; $('fD').value = e ? plain(e.desc) : '';
  $('fA').checked = !!e?.allDay;
  $('fS').value = ymd(a); $('fE').value = ymd(b);
  $('fSt').value = e?.allDay ? '10:00' : hm(a); $('fEt').value = e?.allDay ? '11:00' : hm(b);
  $('eErr').textContent = ''; $('del').hidden = !e; $('del').textContent = '삭제'; $('del').classList.remove('sure');
  setKind(e ? (e.todo ? 'td' : 'ev') : k); allDay();
  orig = form();
  $('edit').showModal();
  if (e) document.activeElement?.blur(); else $('fN').focus();
}
function form() {
  const all = $('fA').checked, t = stampOf();
  return {
    todo: kind === 'td', name: $('fN').value.trim(), desc: $('fD').value, place: $('fP').value.trim(), allDay: all,
    start: all ? $('fS').value : t.s.getTime(), end: all ? ($('fE').value && ymd(add(pd($('fE').value), 1))) : t.e.getTime()
  };
}
async function busy(btn, text, fn) {
  const old = btn.textContent, all = $('frm').querySelectorAll('button');
  all.forEach(b => b.disabled = true); btn.textContent = text; $('eErr').textContent = '';
  try { await fn(); $('edit').close(); }
  catch (e) { $('eErr').textContent = why(e); if (e.message === 'not_found') load(true); }
  finally { all.forEach(b => b.disabled = false); btn.textContent = old; }
}
$('frm').addEventListener('submit', ev => {
  ev.preventDefault();
  const f = form(), e = cur;
  if (!f.name) { $('eErr').textContent = '제목을 적어 주세요.'; return; }
  if (!f.start || !f.end) { $('eErr').textContent = '날짜와 시각을 확인해 주세요.'; return; }
  if (f.allDay ? f.end <= f.start : f.end < f.start) { $('eErr').textContent = '종료가 시작보다 빨라요.'; return; }
  busy($('save'), '저장 중…', async () => {
    let r;
    if (e) {
      const patch = {};
      for (const k of ['name', 'desc', 'place']) if (f[k] !== orig[k]) patch[k] = f[k];
      if (f.allDay !== orig.allDay || f.start !== orig.start || f.end !== orig.end) patch.when = { allDay: f.allDay, start: f.start, end: f.end };
      if (!Object.keys(patch).length) return;
      r = await call('update', { id: e.id, start: e.start, patch });
      items.delete(keyOf(e));
    } else r = await call('create', { event: f });
    gen++; items.set(keyOf(r), r); keep();
    sel = ymd(first(r)); view = mon(first(r), 0); draw();
    toast(e ? '고쳤어요.' : '구글 캘린더에 넣었어요.'); load(true);
  });
});
$('del').addEventListener('click', () => {
  const b = $('del'), e = cur;
  if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = '정말 삭제'; return; }
  busy(b, '삭제 중…', async () => {
    await call('remove', { id: e.id, start: e.start });
    gen++; items.delete(keyOf(e)); keep(); draw(); toast('삭제했어요.');
  });
});
$('seg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setKind(b.dataset.k); });
$('fA').addEventListener('change', () => {
  if (!$('fA').checked && stampOf().e <= stampOf().s) setEnd(new Date(stampOf().s.getTime() + 3600000));
  allDay();
});
// 시작을 옮기면 길이는 그대로 두고 종료도 같이 옮긴다.
for (const i of ['fS', 'fSt']) $(i).addEventListener('change', () => { const { s } = stampOf(); if (!isNaN(s) && gap >= 0) setEnd(new Date(s.getTime() + gap)); });
for (const i of ['fE', 'fEt']) $(i).addEventListener('change', () => { const { s, e } = stampOf(); if (e >= s) gap = e - s; });
$('cancel').addEventListener('click', () => $('edit').close());

const toggling = new Set();
async function toggle(k) {
  const e = items.get(k);
  if (!e || toggling.has(k)) return;
  toggling.add(k); gen++;
  const done = !e.done;
  items.set(k, { ...e, done }); draw();
  try { items.set(k, await call('update', { id: e.id, start: e.start, patch: { done } })); toast(done ? '완료했어요.' : '다시 할 일로 옮겼어요.'); }
  catch (err) { items.set(k, e); toast(why(err)); if (err.message === 'not_found') load(true); }
  finally { gen++; toggling.delete(k); keep(); draw(); }
}

/* ---------- 누르기 ---------- */
$('prev').onclick = () => go(mon(view, -1));
$('next').onclick = () => go(mon(view, 1));
$('today').onclick = () => { sel = ymd(new Date()); tab('cal'); go(new Date()); };
$('fab').onclick = () => openEdit(null, $('app').dataset.tab === 'todo' ? 'td' : 'ev');
document.querySelector('nav').addEventListener('click', e => { const b = e.target.closest('button'); if (b) tab(b.dataset.tab); });
$('grid').addEventListener('click', e => {
  const b = e.target.closest('[data-d]'); if (!b) return;
  sel = b.dataset.d;
  const d = pd(sel);
  if (d.getMonth() !== view.getMonth()) go(d); else { drawGrid(); drawDay(); }
  $('grid').querySelector(`[data-d="${sel}"]`)?.focus({ preventScroll: true });
});
$('app').addEventListener('click', e => {
  const c = e.target.closest('[data-ck]'), b = e.target.closest('[data-ed]');
  if (c) toggle(c.dataset.ck); else if (b && items.has(b.dataset.ed)) openEdit(items.get(b.dataset.ed));
});
let touch = null;
$('cal').addEventListener('touchstart', e => { touch = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
$('cal').addEventListener('touchend', e => {
  if (!touch) return;
  const dx = e.changedTouches[0].clientX - touch[0], dy = e.changedTouches[0].clientY - touch[1]; touch = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 2) go(mon(view, dx < 0 ? 1 : -1));
}, { passive: true });

/* ---------- 연결과 설정 ---------- */
const URL_OK = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/;
const linkOf = c => location.origin + location.pathname + '#c=' + btoa(JSON.stringify([c.url, c.key])).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
function fromLink(s) {
  const m = /#c=([\w-]+)/.exec(s); if (!m) return null;
  try {
    const [url, key] = JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')));
    return URL_OK.test(url) && /^[\w-]{32,}$/.test(key) ? { url, key } : null;
  } catch { return null; }
}
function newKey() {
  let k = store.get('newKey');
  if (!k) { k = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join(''); store.set('newKey', k); }
  return k;
}
// 앱 안에 든 브라우저는 clipboard API를 막아 두기도 해서 옛 방식으로 한 번 더 해 본다.
function copyOld(t) {
  const a = document.createElement('textarea');
  a.value = t; a.style.cssText = 'position:fixed;top:0;opacity:0';
  (document.querySelector('dialog[open]') || document.body).append(a);
  a.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { a.remove(); }
}
async function copy(t, done) {
  let ok = true;
  try { await navigator.clipboard.writeText(t); } catch { ok = copyOld(t); }
  toast(ok ? done : '복사하지 못했어요. 크롬에서 열어 주세요.');
}
let code = '';
function screen() {
  const yes = !!conn;
  document.body.classList.toggle('off', !yes);
  $('app').hidden = !yes; $('setup').hidden = yes;
  if (yes) { tab('cal'); draw(); load(); return; }
  status(''); $('month').textContent = '나의 일정·할 일';
  fetch('server/Code.gs').then(r => r.ok ? r.text() : '').then(t => { code = t; }).catch(() => {});
}
$('copyCode').onclick = () => code.includes('__KEY__') ? copy(code.replace('__KEY__', newKey()), '복사했어요. 구글에 붙여 넣으세요.') : toast('인터넷 연결을 확인하고 다시 눌러 주세요.');
$('conn').addEventListener('submit', async e => {
  e.preventDefault();
  const v = $('url').value.trim(), b = $('conn').querySelector('button');
  const c = fromLink(v) || (URL_OK.test(v) ? { url: v, key: newKey() } : null);
  if (!c) { $('connErr').textContent = '"https://script.google.com/"으로 시작해서 "/exec"로 끝나는 웹 앱 URL을 붙여 넣어 주세요.'; return; }
  $('connErr').textContent = ''; b.disabled = true; b.textContent = '연결 중…';
  try {
    const t = ymd(new Date()), n = ymd(add(new Date(), 1));
    await call('load', { from: t, to: n, todoFrom: t, todoTo: n }, c);
    if (!store.set('conn', c)) throw new Error('이 브라우저에 저장할 수 없어요.');
    conn = c; store.del('newKey'); $('url').value = '';
    screen(); toast('구글 캘린더와 연결했어요.');
  } catch (err) { $('connErr').textContent = why(err); }
  finally { b.disabled = false; b.textContent = '연결하기'; }
});
function readHash() {
  if (!location.hash.startsWith('#c=')) return;
  const c = fromLink(location.hash);
  history.replaceState(null, '', location.pathname);   // 주소창과 방문 기록에 키를 남기지 않는다.
  if (conn) { toast('이 기기는 이미 연결되어 있어요.'); return; }
  if (c) { $('url').value = linkOf(c); $('connErr').textContent = ''; toast('연결 주소를 받았어요. 연결하기를 눌러 주세요.'); $('conn').scrollIntoView({ block: 'center' }); }
}
addEventListener('hashchange', readHash);

$('gear').onclick = () => { $('qr').hidden = true; $('off').classList.remove('sure'); $('off').textContent = '이 기기에서 연결 끊기'; $('prefs').showModal(); };
$('pClose').onclick = () => $('prefs').close();
$('reload').onclick = () => { $('prefs').close(); toast('새로 불러오는 중…'); load(true); };
$('share').onclick = () => {
  const q = qrcode(0, 'M'); q.addData(linkOf(conn)); q.make();
  $('qrImg').innerHTML = q.createImgTag(6, 0); $('qrImg').firstChild.alt = '연결용 QR 코드'; $('qr').hidden = false;
};
$('copyLink').onclick = () => copy(linkOf(conn), '연결 주소를 복사했어요.');
$('off').onclick = () => {
  const b = $('off');
  if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = '한 번 더 누르면 끊어요'; return; }
  store.del('conn'); store.del('items'); conn = null; items = new Map(); savedAt = 0; loaded = {}; gen++;
  $('prefs').close(); screen();
};
for (const i of ['edit', 'prefs']) $(i).addEventListener('click', e => { if (e.target === $(i) && i === 'prefs') $(i).close(); });

let ask = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; $('inst').hidden = false; });
addEventListener('appinstalled', () => { ask = null; $('inst').hidden = true; });
$('inst').onclick = () => { ask?.prompt(); ask = null; $('inst').hidden = true; };

let shown = ymd(new Date());
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !conn) return;
  const t = ymd(new Date());
  if (t !== shown) { if (sel === shown) { sel = t; view = mon(new Date(), 0); } shown = t; }
  draw(); load();
});
addEventListener('online', () => load(true));
addEventListener('offline', () => conn && status('인터넷에 연결되어 있지 않아요. 저장해 둔 일정을 보여 드려요.'));

const old = conn && store.get('items');
if (old) { savedAt = old.at; for (const e of old.list) items.set(keyOf(e), e); }
screen(); readHash();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
