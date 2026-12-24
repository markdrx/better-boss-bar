'use strict';
/*
 * The window over the game lives in a process of its own (ui/main.js), started with the Toolbox's Electron. The Toolbox itself
 * may be running without windows (the launcher starts bin/index-cli.js), and there it cannot open one.
 * The two talk over a named pipe, one JSON message per line. When the pipe closes the window's process ends.
 */
const path = require('path');
const fs = require('fs');
const net = require('net');
const { spawn } = require('child_process');

function findElectron() {
    const list = [process.execPath, path.resolve(__dirname, '..', '..', '..', '..', 'electron', 'electron.exe'), path.resolve(__dirname, '..', '..', '..', 'node_modules', 'electron', 'dist', 'electron.exe')];
    return list.find(f => /electron|toolbox/i.test(path.basename(f)) && fs.existsSync(f)) || null;
}

class Overlay {
    /** `onMoved(x, y)`: the player dragged it. `onError(text)`: there will be no window. */
    constructor(settings, onMoved, onError) {
        this.settings = settings; this.shown = false; this.edit = false; this.closed = false;
        this.socket = null; this.rows = null; this.onError = onError;
        const exe = findElectron();
        if (!exe) throw new Error('electron.exe was not found');
        const pipe = (process.platform === 'win32' ? '\\\\.\\pipe\\' : '/tmp/') + 'better-boss-bar-' + process.pid + '-' + Math.random().toString(36).slice(2);
        this.server = net.createServer(s => {
            if (this.socket || this.closed) { s.destroy(); return; }
            this.socket = s;
            s.setNoDelay(true); s.setEncoding('utf8');
            let buf = '';
            s.on('data', d => {
                buf += d;
                let i;
                while ((i = buf.indexOf('\n')) >= 0) {
                    let m = null;
                    try { m = JSON.parse(buf.slice(0, i)); } catch (e) { /* not ours */ }
                    buf = buf.slice(i + 1);
                    if (m && m[0] === 'moved') onMoved(m[1][0], m[1][1]);
                }
            });
            s.on('error', () => {});
            s.on('close', () => { this.socket = null; });
            // whatever happened while it was starting
            this.layout();
            if (this.rows) this.send('draw', this.rows);
            this.send('show', this.shown);
        });
        this.server.on('error', e => this.fail(e.message));
        this.server.listen(pipe, () => {
            if (this.closed) return;
            const env = Object.assign({}, process.env);
            delete env.ELECTRON_RUN_AS_NODE;                  // set by the launcher: with it Electron opens no windows
            this.child = spawn(exe, [path.join(__dirname, '..', 'ui', 'main.js'), pipe], { env, stdio: 'ignore', windowsHide: false });
            this.child.on('error', e => this.fail(e.message));
            this.child.on('exit', code => this.fail('its process ended (code ' + code + ')'));
        });
    }

    fail(text) { if (this.closed) return; this.close(); this.onError(text); }
    send(name, data) { if (this.socket) this.socket.write(JSON.stringify([name, data]) + '\n'); }

    layout() { const s = this.settings; this.send('layout', { x: s.x, y: s.y, scale: s.scale, iconScale: s.iconScale, opacity: s.opacity, maxBosses: s.maxBosses, edit: this.edit }); }
    setEdit(on) { this.edit = on; this.layout(); }
    draw(rows) { this.rows = rows; this.send('draw', rows); }
    show(on) { if (on !== this.shown) { this.shown = on; this.send('show', on); } }

    close() {
        if (this.closed) return;
        this.closed = true;
        if (this.socket) this.socket.destroy();               // the window's process ends itself on this
        this.server.close();
    }
}

module.exports = Overlay;
