/**
 * ZIP writer — PolyLingo 0.4
 *
 * Just enough of the ZIP format to hand the learner one file: entries are stored without compression (pictures and
 * audio are already compressed, the text is small), names are UTF-8, and every entry carries its CRC-32.
 * No Zip64: an archive is limited to 65,535 entries and 4 GB, far above what this extension produces; the limits are
 * checked and an error is thrown rather than writing a damaged file.
 *
 * Verified with Python's `zipfile.testzip()` and `unzip -t` (see the notes in CHANGELOG 0.3.0) and by a reader in
 * tests/zip-writer.test.js.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PolyLingoFeatures = Object.assign(root.PolyLingoFeatures || {}, api);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_ENTRIES = 65_535;
  const MAX_BYTES = 0xffff_ffff;

  const TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();

  /** @param {Uint8Array} bytes */
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  /** MS-DOS date and time of a local moment (the ZIP format has no time zone; years before 1980 become 1980). */
  function dosDateTime(ms) {
    const d = new Date(ms);
    const year = Math.max(1980, d.getFullYear());
    return {
      date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
      time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    };
  }

  /**
   * @param {{name:string, data:Uint8Array}[]} files names use "/" for folders and must be relative and unique
   * @param {{now?:number}} [options]
   * @returns {Uint8Array}
   */
  function createZip(files, options = {}) {
    if (files.length > MAX_ENTRIES) throw new RangeError('too many files for a ZIP');
    const encoder = new TextEncoder();
    const { date, time } = dosDateTime(options.now ?? Date.now());
    const seen = new Set();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const file of files) {
      const name = String(file.name);
      if (name === '' || name.startsWith('/') || name.includes('\\') || name.split('/').includes('..') || seen.has(name)) throw new Error(`unusable file name: ${name}`);
      seen.add(name);
      const nameBytes = encoder.encode(name);
      const data = file.data;
      const crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true); // version needed
      local.setUint16(6, 0x0800, true); // UTF-8 names
      local.setUint16(8, 0, true); // stored
      local.setUint16(10, time, true);
      local.setUint16(12, date, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, nameBytes.length, true);
      local.setUint16(28, 0, true);
      parts.push(new Uint8Array(local.buffer), nameBytes, data);

      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true);
      entry.setUint16(4, 20, true);
      entry.setUint16(6, 20, true);
      entry.setUint16(8, 0x0800, true);
      entry.setUint16(10, 0, true);
      entry.setUint16(12, time, true);
      entry.setUint16(14, date, true);
      entry.setUint32(16, crc, true);
      entry.setUint32(20, data.length, true);
      entry.setUint32(24, data.length, true);
      entry.setUint16(28, nameBytes.length, true);
      entry.setUint32(42, offset, true);
      central.push(new Uint8Array(entry.buffer), nameBytes);
      offset += 30 + nameBytes.length + data.length;
      if (offset > MAX_BYTES) throw new RangeError('the ZIP would be larger than 4 GB');
    }
    const centralSize = central.reduce((n, p) => n + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);
    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const part of all) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }

  return { createZip, crc32 };
});
