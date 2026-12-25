'use strict';
// Draws what index.js sends. The bar jumps to the new HP in the next frame, with no easing: what was just lost
// stays behind it in a lighter colour for a moment, so a big hit is still seen.
const HOLD = 350, DRAIN = 0.9;                       // the light part waits this many ms, then shrinks by this share of the bar per second

const short = n => n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(Math.round(n));
// 0.004% is not "0.00%" while the boss lives
const percent = (hp, max) => hp <= 0 ? '0%' : Math.max(0.01, Math.floor(hp / max * 10000) / 100).toFixed(2) + '%';

const list = document.getElementById('list'), boxes = new Map();
let rows = [], frame = 0;

function box(id) {
    let b = boxes.get(id);
    if (b) return b;
    const el = document.createElement('div');
    el.className = 'boss';
    el.innerHTML = '<div class="panel"><div class="top"><div class="name"></div><div class="target"></div><div class="enrage"></div></div>' +
        '<div class="bar"><div class="trail"></div><div class="fill"></div><div class="guard"><div class="gfill"></div><span class="gtext"></span></div><div class="pct"></div></div>' +
        '<div class="low"><div class="hp"></div></div></div><div class="effects"></div>';
    list.appendChild(el);
    b = { el, trail: 0, hold: 0, at: 0, last: null };
    for (const k of ['name', 'target', 'enrage', 'trail', 'fill', 'guard', 'gfill', 'gtext', 'pct', 'hp', 'effects']) b['$' + k] = el.querySelector('.' + k);
    boxes.set(id, b);
    return b;
}
const remaining = ms => ms >= 3600000 ? Math.floor(ms / 3600000) + 'h' : ms >= 60000 ? Math.floor(ms / 60000) + 'm' : String(Math.ceil(ms / 1000));
function effects(b, list, now) {
    if (list.length) b.strip = true;                    // the row stays once there was one, so the box does not keep changing its height
    if (list.some(e => e.missing)) b.tall = true;       // and room for the bigger icons, likewise
    b.$effects.hidden = !b.strip;
    b.$effects.classList.toggle('tall', !!b.tall);
    const box = b.$effects;
    while (box.children.length > list.length) box.lastChild.remove();
    list.forEach((e, i) => {
        let el = box.children[i];
        if (!el) { el = document.createElement('div'); el.innerHTML = '<img draggable="false"><b></b><i></i><span></span><img class="mark" draggable="false">'; box.appendChild(el); }
        const [img, letters, stacks, time, mark] = el.children, ms = e.ends ? Math.max(0, e.ends - now) : 0;
        el.effect = e;
        el.className = 'effect' + (e.buff ? ' buff' : '') + (e.missing ? ' missing' + (e.mine ? ' mine' : '') : e.own && !e.buff ? ' own' : '') + (e.ends && ms < 3000 ? ' soon' : '');
        const src = e.icon === null ? '' : 'icons/' + e.icon + '.png';
        if (img.getAttribute('src') !== src) img.setAttribute('src', src);
        const small = typeof e.mark === 'number' ? 'icons/' + e.mark + '.png' : '';
        if (mark.getAttribute('src') !== small) mark.setAttribute('src', small);
        mark.hidden = !small;
        img.hidden = !src; text(letters, src ? '' : e.name.slice(0, 3));
        text(stacks, e.stacks > 1 ? String(e.stacks) : '');
        text(time, e.ends ? remaining(ms) : '');
    });
}
const until = ms => remaining(ms).replace(/\d$/, '$&s');
const text = (el, s) => { if (el.textContent !== s) el.textContent = s; };

function paint() {
    frame = 0;
    const now = Date.now();
    let again = false;
    for (const [id, b] of boxes) if (!rows.some(r => r.id === id)) { b.el.remove(); boxes.delete(id); }
    place();
    rows.forEach((r, i) => {
        const b = box(r.id), f = Math.min(1, Math.max(0, r.hp / r.max));
        if (b.last === null || f > b.last) b.trail = f;                       // first seen, or healed
        else if (f < b.last) { if (b.trail <= b.last) b.hold = now + HOLD; }
        b.last = f;
        if (b.trail > f && now > b.hold) b.trail = Math.max(f, b.trail - DRAIN * Math.min(100, now - Math.max(b.at, b.hold)) / 1000);
        b.at = now;
        if (b.trail > f) again = true;
        b.$fill.style.transform = 'scaleX(' + f + ')';
        b.$trail.style.transform = 'scaleX(' + b.trail + ')';
        const secs = r.enrageEnds ? Math.max(0, Math.ceil((r.enrageEnds - now) / 1000)) : 0;
        b.el.className = 'boss' + (r.enraged ? ' rage' : '') + (r.dead ? ' dead' : '') + (r.guard ? ' guarded ' + r.guard.kind : '') + (i ? ' behind' : '');
        b.el.style.setProperty('--n', i); b.el.style.zIndex = rows.length - i;
        text(b.$name, r.name);
        b.$guard.hidden = !r.guard;
        const g = r.guard, sized = !!g && g.left !== undefined;
        b.$gfill.hidden = !g || !g.size;
        if (g && g.size) b.$gfill.style.transform = 'scaleX(' + (sized ? g.left / g.size : 0.02) + ')';
        if (g) text(b.$gtext, (sized ? 'SHIELD ' + (g.guessed ? '~' : '') + short(g.left) + ' / ' + short(g.size) : g.text) + (r.guard.ends ? '  ' + until(Math.max(0, r.guard.ends - now)) : ''));
        text(b.$pct, r.dead ? 'Defeated' : percent(r.hp, r.max));
        b.$enrage.hidden = !r.enraged; text(b.$enrage, b.$enrage.classList.toggle('good', !!r.enrageForGood) ? 'ENRAGED' : secs ? 'ENRAGED ' + secs + 's' : 'ENRAGED');
        b.$target.hidden = !(r.onMe || r.target); b.$target.className = 'target' + (r.onMe ? ' me' : ''); text(b.$target, r.onMe ? 'On you' : r.target ? 'On ' + r.target : '');
        text(b.$hp, short(r.hp) + ' / ' + short(r.max));
        if (i) b.$effects.hidden = true; else effects(b, r.effects || [], now);
    });
    tooltip();
    if (again) ask();
}
/** The bar in front stays where it was put. Only where the screen ends above it, it makes room for the names of those behind it. */
function place() {
    list.style.marginTop = room.behind * room.up + Math.max(0, (rows.length - 1) * room.up - room.free) + 'px';
}
let room = { up: 0, behind: 0, free: 0 };      // from ui/main.js
function ask() { if (!frame) frame = requestAnimationFrame(paint); }

// ---- the tooltip of the debuff under the mouse. The window lets the mouse through to the game, so ui/main.js tells where it is.
const tip = document.getElementById('tip'), [tipName, tipText, tipState] = tip.children;
let mouse = null;
document.documentElement.appendChild(tip);      // out of the body, whose zoom would be on top of its own
function tooltip() {
    const at = mouse && !document.body.classList.contains('edit') ? document.elementFromPoint(mouse[0], mouse[1]) : null;
    const el = at && at.closest('.effect'), e = el && el.effect;
    tip.hidden = !e;
    if (!e) return;
    const ms = e.ends ? Math.max(0, e.ends - Date.now()) : 0;
    text(tipName, e.tip[0]); text(tipText, e.tip[1] || '');
    text(tipState, e.missing ? 'Missing' : [e.stacks > 1 ? e.stacks + ' stacks' : '', e.ends ? until(ms) + ' left' : '', e.own && !e.buff ? 'yours' : ''].filter(Boolean).join(', '));
    // under the icon, or over it where the screen ends; in pixels of the window, which #tip has its own zoom in
    const z = tip.style.zoom || 1, r = el.getBoundingClientRect(), own = z * (el.closest('.effects') ? icons : 1);
    const w = tip.offsetWidth * z, h = tip.offsetHeight * z, bottom = Math.min(innerHeight, screenBottom());
    const x = Math.max(0, Math.min(innerWidth - w, r.left * own)), under = r.bottom * own + 6 * z;
    tip.style.left = x / z + 'px';
    tip.style.top = (under + h <= bottom ? under : Math.max(0, r.top * own - 6 * z - h)) / z + 'px';
}
const screenBottom = () => screen.availTop + screen.availHeight - window.screenY;
let icons = 1;

// ---- dragging, while the bar is unlocked (`bbb move`)
const { ipcRenderer } = require('electron');
const page = document.documentElement;      // all of the window: the empty part below the bars catches the mouse too
let dragging = false;
page.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !document.body.classList.contains('edit')) return;
    dragging = true;
    page.setPointerCapture(e.pointerId);
    ipcRenderer.send('drag', 'start', e.screenX, e.screenY);
});
page.addEventListener('pointermove', e => { if (dragging) ipcRenderer.send('drag', 'move', e.screenX, e.screenY); });
for (const n of ['pointerup', 'pointercancel']) page.addEventListener(n, e => { if (dragging) { dragging = false; ipcRenderer.send('drag', 'end', e.screenX, e.screenY); } });

ipcRenderer.on('better-boss-bar', (_, what, d) => {
    if (what === 'draw') { rows = d; ask(); }
    else if (what === 'mouse') { mouse = d; tooltip(); }
    else if (what === 'style') { document.body.style.zoom = tip.style.zoom = d.scale; icons = d.iconScale; room = d; page.style.setProperty('--up', d.up + 'px'); page.style.setProperty('--right', d.right + 'px'); ask(); page.style.setProperty('--icons', d.iconScale); list.style.opacity = d.opacity; document.body.classList.toggle('edit', d.edit); }
});
