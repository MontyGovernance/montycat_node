import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { Engine } from '../dist/core/engine.js';

/** A stand-in engine answering the transfer commands from memory. */
async function withFakeEngine(text, run) {
  const files = new Map();
  const uploads = new Map();
  const requests = [];
  const answer = (raw) => {
    requests.push(raw);
    const ok = (payload) => ({ status: true, payload, error: null });
    switch (raw[0]) {
      case 'export':
        files.set('s.k.1.mcx', text);
        return ok({ file: '/srv/exports/s.k.1.mcx', count: 3, bytes: text.length, sha256: 'abc' });
      case 'export-download': {
        const all = files.get(raw[2]);
        const offset = Number(raw[4]);
        const newline = all.indexOf('\n', offset);
        const end = newline < 0 ? all.length : newline + 1; // one line per chunk
        return ok({ data: all.slice(offset, end), next: end, done: end >= all.length, size: all.length });
      }
      case 'export-upload': {
        const current = uploads.get(raw[2]) ?? '';
        assert.equal(Number(raw[4]), current.length);
        const next = current + raw[6];
        uploads.set(raw[2], next);
        if (raw[7] === 'final') { files.set(raw[2], next); uploads.delete(raw[2]); }
        return ok({ size: next.length, done: raw[7] === 'final' });
      }
      case 'import':
        return ok({ import: 'done', count: 3, file: files.get(raw[raw.indexOf('file') + 1]) });
      case 'export-remove':
        return ok({ removed: files.delete(raw[2]) });
      default:
        throw new Error(`unexpected ${raw[0]}`);
    }
  };
  const server = net.createServer((socket) => {
    let buffer = '';
    socket.on('data', (data) => {
      buffer += data.toString();
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        socket.write(`${JSON.stringify(answer(JSON.parse(line).raw))}\n`);
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const engine = new Engine({
      host: '127.0.0.1', port: server.address().port, username: 'root', password: 'secret', store: 'shop',
    });
    await run(engine, { files, requests });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'montycat-node-'));

test('exportKeyspace downloads to a private local file and removes the server copy', async () => {
  await withFakeEngine('header\nrecord\nend\n', async (engine, { files, requests }) => {
    const target = path.join(tempDir(), 'docs.mcx');
    const reply = await engine.exportKeyspace({ keyspace: 'docs', path: target });
    assert.equal(reply.status, true);
    assert.equal(reply.payload.saved_to, target);
    assert.equal(fs.readFileSync(target, 'utf8'), 'header\nrecord\nend\n');
    assert.equal(fs.statSync(target).mode & 0o777, 0o600);
    assert.deepEqual(requests[0], ['export', 'store', 'shop', 'keyspace', 'docs']);
    assert.equal(requests.filter((r) => r[0] === 'export-download').length, 3);
    assert.equal(requests.at(-1)[0], 'export-remove');
    assert.equal(files.size, 0);

    const again = await engine.exportKeyspace({ keyspace: 'docs', path: target });
    assert.equal(again.status, false);
    assert.match(again.error, /already exists/);
  });
});

test('importKeyspace uploads in order, imports, and removes the server copy', async () => {
  await withFakeEngine('', async (engine, { files, requests }) => {
    const source = path.join(tempDir(), 'in.mcx');
    fs.writeFileSync(source, 'header\nrecord\nend\n');
    const reply = await engine.importKeyspace({ keyspace: 'docs', path: source, allowDangling: true, store: 'other' });
    assert.equal(reply.status, true);
    assert.equal(reply.payload.file, 'header\nrecord\nend\n');
    const imported = requests.find((r) => r[0] === 'import');
    assert.deepEqual(imported.slice(0, 6), ['import', 'store', 'other', 'keyspace', 'docs', 'file']);
    assert.match(imported[6], /^upload\./);
    assert.equal(imported[7], 'allow-dangling');
    assert.equal(requests.at(-1)[0], 'export-remove');
    assert.equal(files.size, 0);
  });
});

test('exportStore and importStore omit the keyspace', async () => {
  await withFakeEngine('header\nrecord\nend\n', async (engine, { requests }) => {
    const target = path.join(tempDir(), 'shop.mcx');
    assert.equal((await engine.exportStore({ path: target })).status, true);
    assert.deepEqual(requests[0], ['export', 'store', 'shop']);
    const reply = await engine.importStore({ path: target, store: 'copy' });
    assert.equal(reply.status, true);
    const imported = requests.find((r) => r[0] === 'import');
    assert.deepEqual(imported.slice(0, 4), ['import', 'store', 'copy', 'file']);
  });
});
