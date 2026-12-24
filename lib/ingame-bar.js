'use strict';
/*
 * Makes an invisible copy of the game's own boss bar (S1Game/CookedPC/Art_Data/Packages/S1UI/S1UI_GageBoss.gpk).
 *
 * The client opens that bar by itself for every boss of its BossGage table that is near, so no packet can keep it away. The Toolbox can give the
 * client another file in place of its own: installer.gpk() puts it into S1Game/CookedPC/_Toolbox while the game runs, and the DLL sends the
 * package map there for each object "<file name>.<object name>" it finds in the file. For that the file must not be compressed. The game's
 * own files are never written to.
 *
 * What is changed in the copy: the movie clip that holds all that is drawn (container_mc) is placed at 1/65536 of its size. Its scripts stay as they
 * are, so whatever the client calls in there is still there. Anything unexpected in the file throws, and nothing is installed.
 */
const need = (ok, what) => { if (!ok) throw new Error('S1UI_GageBoss.gpk is not as expected: ' + what); };

/** LZO1X. */
function unlzo(src, size) {
    const out = Buffer.alloc(size);
    let ip = 0, op = 0, state = 0;
    const more = base => { let n = 0; while (src[ip] === 0) { n += 255; ip++; } return n + base + src[ip++]; };
    const literal = n => { need(op + n <= size && ip + n <= src.length, 'compressed data'); src.copy(out, op, ip, ip + n); ip += n; op += n; };
    if (src[0] > 17) { const n = src[ip++] - 17; literal(n); state = Math.min(n, 4); }
    for (;;) {
        need(ip < src.length, 'compressed data');
        const t = src[ip++];
        let from, n, next;
        if (t < 16 && state === 0) { literal((t || more(15)) + 3); state = 4; continue; }
        if (t < 16) {
            next = t & 3; n = state === 4 ? 3 : 2;
            from = op - (state === 4 ? 0x801 : 1) - (t >> 2) - (src[ip++] << 2);
        } else if (t >= 64) {
            next = t & 3; n = (t >> 5) + 1;
            from = op - 1 - (t >> 2 & 7) - (src[ip++] << 3);
        } else {
            const far = t < 32, mask = far ? 7 : 31;
            n = ((t & mask) || more(mask)) + 2;
            next = src[ip] & 3;
            const back = (src[ip] >> 2) + (src[ip + 1] << 6);
            ip += 2;
            if (!far) from = op - 1 - back;
            else {
                const d = ((t & 8) << 11) + back;
                if (d === 0) { need(op === size, 'compressed data'); return out; }
                from = op - d - 0x4000;
            }
        }
        need(from >= 0 && op + n <= size, 'compressed data');
        while (n--) out[op++] = out[from++];
        state = next;
        if (next) literal(next);
    }
}

const MAGIC = 0x9E2A83C1, FLAGS = 21, COMPRESSION = 109;      // places in the header of a package whose folder name is "None"

function unpack(b) {
    need(b.length > 200 && b.readUInt32LE(0) === MAGIC && b.readUInt16LE(4) === 897 && b.toString('latin1', 12, 21) === '\x05\0\0\0None\0', 'header');
    if (b.readUInt32LE(COMPRESSION) === 0) return Buffer.from(b);
    need(b.readUInt32LE(COMPRESSION) === 2, 'compression');
    const count = b.readUInt32LE(COMPRESSION + 4), parts = [], chunks = [];
    need(count > 0 && count < 100, 'chunks');
    for (let i = 0; i < count; i++) chunks.push([0, 4, 8].map(k => b.readUInt32LE(COMPRESSION + 8 + i * 16 + k)));
    const head = Buffer.concat([b.slice(0, COMPRESSION), Buffer.alloc(8), b.slice(COMPRESSION + 8 + count * 16, chunks[0][2])]);
    head.writeUInt32LE((b.readUInt32LE(FLAGS) & ~0x02000000) >>> 0, FLAGS);
    parts.push(head);
    let length = head.length;
    for (const [at, size, from] of chunks) {
        need(at === length && b.readUInt32LE(from) === MAGIC, 'chunk');
        const block = b.readUInt32LE(from + 4), n = Math.ceil(size / block);
        for (let i = 0, p = from + 16 + n * 8; i < n; i++) {
            const packed = b.readUInt32LE(from + 16 + i * 8);
            parts.push(unlzo(b.slice(p, p + packed), b.readUInt32LE(from + 20 + i * 8)));
            p += packed;
        }
        length += size;
    }
    const out = Buffer.concat(parts);
    need(out.length === length, 'length');
    return out;
}

/** Names and exports: [{ name, entry, size, offset }]; `entry` is the place of its record. */
function read(b) {
    const names = [], exports = [];
    let p = b.readUInt32LE(29);
    for (let i = b.readUInt32LE(25); i > 0; i--) { const n = b.readInt32LE(p); need(n > 0 && n < 200, 'names'); names.push(b.toString('latin1', p + 4, p + 3 + n)); p += 12 + n; }
    p = b.readUInt32LE(37);
    for (let i = b.readUInt32LE(33); i > 0; i--) {
        exports.push({ name: names[b.readUInt32LE(p + 12)], entry: p, size: b.readUInt32LE(p + 32), offset: b.readUInt32LE(p + 36) });
        p += 68 + b.readUInt32LE(p + 44) * 4;
    }
    return { names, exports };
}

function makeInvisible(original) {
    const b = unpack(original), { names, exports } = read(b);
    const bar = exports.find(e => e.name === 'GageBoss');
    need(bar && exports.every(e => e.offset + e.size <= b.length), 'objects');

    // the movie: "GFX", version, length; before it the count of its bytes, and 12 bytes before that the size of the property
    const movie = b.indexOf('GFX', bar.offset), size = b.readUInt32LE(movie + 4), count = movie - 4;
    need(movie > 0 && movie + size <= bar.offset + bar.size && b.readUInt32LE(count) === size && b.readUInt32LE(count - 8) === size + 4, 'movie');

    // on its main timeline: PlaceObject2, flags "name, matrix, character", an empty matrix, "container_mc"
    let at = movie + 8 + Math.ceil((5 + 4 * (b[movie + 8] >> 3)) / 8) + 4, place = 0;
    for (const end = movie + size; at < end;) {
        const h = b.readUInt16LE(at);
        let n = h & 63, body = at + 2;
        if (n === 63) { n = b.readUInt32LE(body); body += 4; }
        if (h >> 6 === 26 && n === 19 && b[body] === 0x26 && b[body + 5] === 0 && b.toString('latin1', body + 6, body + 18) === 'container_mc') { need(!place, 'two containers'); place = body; }
        at = body + n;
    }
    need(place && at === movie + size, 'movie clip');

    // The matrix gets one byte longer (scale 1/65536 both ways, no rotation, no move), and so do the tag, the movie, its property and the object.
    const matrix = place + 5;
    const out = Buffer.concat([b.slice(0, matrix), Buffer.from([0x89, 0x40]), b.slice(matrix + 1)]);
    const add = o => out.writeUInt32LE(out.readUInt32LE(o) + 1, o);
    // the length of the tag is in its first two bytes, or in four more behind them
    if ((b.readUInt16LE(place - 6) & 63) === 63 && b.readUInt32LE(place - 4) === 19) add(place - 4);
    else { need(b.readUInt16LE(place - 2) === (26 << 6 | 19), 'tag'); out.writeUInt16LE(26 << 6 | 20, place - 2); }
    add(movie + 4); add(count); add(count - 8); add(bar.entry + 32);
    for (const e of exports) {
        if (e.offset > bar.offset) add(e.entry + 36);
        // the picture's stand-in must not take the place of the real picture
        if (e.name === 'GageBoss_I1C') { const other = names.indexOf('GageBoss_I1C_dup'); need(other >= 0, 'names'); out.writeUInt32LE(other, e.entry + 12); }
    }
    return out;
}

module.exports = { makeInvisible, unpack, read, SOURCE: ['S1Game', 'CookedPC', 'Art_Data', 'Packages', 'S1UI', 'S1UI_GageBoss.gpk'], NAME: 'S1UI_GageBoss.gpk' };
