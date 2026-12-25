'use strict';
// The window's own process, started by lib/overlay.js. Transparent, always on top, never takes the keyboard, and clicks go
// through it to the game, except while it is being moved (`edit`).
const { app, BrowserWindow, ipcMain, screen } = require('electron');
const net = require('net');
const path = require('path');

const UP = 26, RIGHT = 14;       // each boss behind the one in front looks out this far above it and to the right
const WIDTH = 560, PANEL = 82, PAD = 8, LINE = 540, ICONS = 15, TIP = 170;       // TIP: room for a tooltip under the last debuffs
/** Height of one boss: the box and its debuffs, in as many lines as 15 of them can take at this size (36 px each, two bigger ones among them). */
const row = z => PANEL + 4 * z + Math.ceil((ICONS * 36 + 32) * z / (LINE - 36 * z)) * 52 * z;
/** Room over the bar in front for the ones behind it. The saved place is that of the bar in front, not of the window. */
const behind = () => Math.max(0, layout.maxBosses - 1), above = () => Math.round(UP * behind() * layout.scale);
let win = null, layout = null, edit = false, loaded = false, last = null, shown = false;

app.setPath('userData', path.join(app.getPath('temp'), 'better-boss-bar-window'));
app.on('window-all-closed', () => app.exit(0));

/** Saved place if a screen still covers it, else the top centre of the main one. */
function bounds() {
    const s = layout, width = Math.round(WIDTH * s.scale), full = Math.round((WIDTH + RIGHT * behind()) * s.scale), height = above() + Math.round((row(s.iconScale || 1) + PAD + TIP) * s.scale);
    if (Number.isFinite(s.x) && Number.isFinite(s.y)) {
        const cx = s.x + width / 2, cy = s.y + 20;
        if (screen.getAllDisplays().some(d => cx >= d.bounds.x && cx < d.bounds.x + d.bounds.width && cy >= d.bounds.y && cy < d.bounds.y + d.bounds.height)) return { x: s.x, y: s.y - above(), width: full, height };
    }
    const a = screen.getPrimaryDisplay().bounds;
    return { x: Math.round(a.x + (a.width - width) / 2), y: a.y + 110 - above(), width: full, height };
}
const page = (name, data) => { if (win && loaded) win.webContents.send('better-boss-bar', name, data); };
/** How much of the room over the bar in front is on the screen, in pixels of the page. */
function free() { const b = win.getBounds(); return Math.max(0, b.y + above() - screen.getDisplayMatching(b).bounds.y) / layout.scale; }
const style = () => page('style', { scale: layout.scale, iconScale: layout.iconScale || 1, opacity: layout.opacity, edit, up: UP, right: RIGHT, behind: behind(), free: free() });

function open(moved) {
    win = new BrowserWindow(Object.assign(bounds(), {
        title: 'Better Boss Bar', frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
        show: false, skipTaskbar: true, focusable: false, alwaysOnTop: true, hasShadow: false,
        webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false, spellcheck: false, devTools: false },
    }));
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true);
    win.on('page-title-updated', e => e.preventDefault());
    // Dragging is done here: Windows does not move a window by its drag region when that window never takes the focus.
    let from = null;
    ipcMain.on('drag', (_, what, x, y) => {
        if (what === 'start') { const b = win.getBounds(); from = edit ? { x, y, b } : null; return; }
        if (!from || !edit) return;
        const b = Object.assign({}, from.b, { x: Math.round(from.b.x + x - from.x), y: Math.round(from.b.y + y - from.y) });
        win.setBounds(b);
        if (what === 'end') { from = null; layout.x = b.x; layout.y = b.y + above(); style(); moved([layout.x, layout.y]); }
    });
    win.webContents.once('did-finish-load', () => { loaded = true; style(); if (last) page('draw', last); show(shown); });
    win.loadFile(path.join(__dirname, 'index.html'));
}
// Clicks and mouse moves go to the game, so for the tooltips the window asks Windows where the mouse is. A mouse that has not moved for
// a while shows none: in a fight the game hides it, and it may be left lying over a debuff.
const REST = 10000;
let mouse = null, at = '', movedAt = 0;
function look() {
    if (!shown || !loaded) return;
    const p = screen.getCursorScreenPoint(), b = win.getBounds(), k = p.x + ',' + p.y;
    if (k !== at) { at = k; movedAt = Date.now(); }
    const x = p.x - b.x, y = p.y - b.y, over = !edit && x >= 0 && y >= 0 && x < b.width && y < b.height && Date.now() - movedAt < REST;
    const now = over ? [x, y] : null;
    if (String(now) !== String(mouse)) { mouse = now; page('mouse', now); }
}
setInterval(look, 60);

function show(on) {
    shown = on;
    if (!win || !loaded) return;
    if (on) { win.showInactive(); win.setAlwaysOnTop(true, 'screen-saver'); } else win.hide();
}

app.whenReady().then(() => {
    const s = net.connect(process.argv[process.argv.length - 1]);
    s.setNoDelay(true); s.setEncoding('utf8');
    s.on('error', () => app.exit(0));
    s.on('close', () => app.exit(0));
    let buf = '';
    s.on('data', d => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
            const m = JSON.parse(buf.slice(0, i));
            buf = buf.slice(i + 1);
            if (m[0] === 'draw') { last = m[1]; page('draw', last); }
            else if (m[0] === 'show') show(m[1]);
            else if (m[0] === 'layout') {
                const was = edit;
                layout = m[1]; edit = layout.edit;
                if (!win) open(p => s.write(JSON.stringify(['moved', p]) + '\n'));
                else { win.setBounds(bounds()); style(); }
                if (edit !== was) {
                    win.setIgnoreMouseEvents(!edit);
                    // A window that may not take the focus throws every real click away (it answers WM_MOUSEACTIVATE with
                    // MA_NOACTIVATEANDEAT), so it may while it is being moved. The change takes it off the top and out of hiding.
                    win.setFocusable(edit);
                    win.setSkipTaskbar(true);
                    win.setAlwaysOnTop(true, 'screen-saver');
                }
            }
        }
    });
});
