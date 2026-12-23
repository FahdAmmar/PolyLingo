'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createZip, crc32 } = require('../features/zip-writer.js');

const bytes = (s) => new TextEncoder().encode(s);

/** A small independent reader: walks the central directory like an unzip tool would. */
function readZip(zip) {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = zip.length - 22;
  assert.equal(v.getUint32(eocd, true), 0x06054b50, 'end of central directory');
  const count = v.getUint16(eocd + 10, true);
  let at = v.getUint32(eocd + 16, true);
  const out = {};
  for (let i = 0; i < count; i++) {
    assert.equal(v.getUint32(at, true), 0x02014b50);
    const crc = v.getUint32(at + 16, true), size = v.getUint32(at + 24, true), nameLength = v.getUint16(at + 28, true), offset = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
    assert.equal(v.getUint32(offset, true), 0x04034b50, 'local header');
    assert.equal(v.getUint16(offset + 8, true), 0, 'stored');
    const start = offset + 30 + v.getUint16(offset + 26, true) + v.getUint16(offset + 28, true);
    const data = zip.subarray(start, start + size);
    assert.equal(crc32(data), crc, `crc of ${name}`);
    out[name] = data;
    at += 46 + nameLength;
  }
  return out;
}

test('crc32 matches the published check values', () => {
  assert.equal(crc32(bytes('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test('a zip with text, binary data and a folder reads back byte for byte', () => {
  const binary = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) % 256);
  const files = [{ name: 'basic.txt', data: bytes('Haus\tHouse\n') }, { name: 'media/polylingo-1.jpg', data: binary }, { name: 'مرحبا.txt', data: bytes('ü') }, { name: 'empty.txt', data: new Uint8Array(0) }];
  const read = readZip(createZip(files, { now: new Date(2026, 11, 20, 10, 30, 12).getTime() }));
  assert.deepEqual(Object.keys(read), ['basic.txt', 'media/polylingo-1.jpg', 'مرحبا.txt', 'empty.txt']);
  assert.deepEqual([...read['media/polylingo-1.jpg']], [...binary]);
  assert.equal(new TextDecoder().decode(read['basic.txt']), 'Haus\tHouse\n');
  assert.equal(read['empty.txt'].length, 0);
});

test('the zip header carries the time, UTF-8 names and the right sizes', () => {
  const zip = createZip([{ name: 'a.txt', data: bytes('abc') }], { now: new Date(2026, 11, 20, 10, 30, 12).getTime() });
  const v = new DataView(zip.buffer);
  assert.equal(v.getUint16(6, true) & 0x0800, 0x0800);
  assert.equal(v.getUint16(10, true), (10 << 11) | (30 << 5) | 6);
  assert.equal(v.getUint16(12, true), ((2026 - 1980) << 9) | (12 << 5) | 20);
  assert.equal(zip.length, 30 + 5 + 3 + 46 + 5 + 22);
});

test('unusable names and too many files are refused instead of writing a broken archive', () => {
  for (const name of ['', '/abs.txt', '../up.txt', 'a/../b.txt', 'back\\slash.txt']) assert.throws(() => createZip([{ name, data: bytes('x') }]), /unusable/, name);
  assert.throws(() => createZip([{ name: 'a', data: bytes('x') }, { name: 'a', data: bytes('y') }]), /unusable/);
  assert.throws(() => createZip(Array.from({ length: 65_536 }, (_, i) => ({ name: `f${i}`, data: new Uint8Array(0) }))), /too many/);
});

test('an empty archive is still a valid zip', () => {
  const zip = createZip([]);
  assert.equal(zip.length, 22);
  assert.deepEqual(readZip(zip), {});
});
