import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';

import { InMemory, InMemoryDistributed } from '../dist/core/inmemory.js';
import { Persistent, PersistentDistributed } from '../dist/core/persistent.js';
import { hasBlankFieldName } from '../dist/functions/storeGenericFunctions.js';

const MESSAGE = /Field names must not be empty or whitespace-only/;

test('hasBlankFieldName flags empty and whitespace-only names at any depth', () => {
  for (const value of [
    { '': 1 },
    { ' ': 1 },
    { '\t': 1 },
    { '\n\r ': 1 },
    { a: { ' ': 1 } },
    { a: [{ '': 2 }] },
    { a: [[{ b: { '': 3 } }]] },
    [{ '': 1 }],
  ]) {
    assert.equal(hasBlankFieldName(value), true, JSON.stringify(value));
  }
});

test('hasBlankFieldName allows empty values and names with surrounding text', () => {
  for (const value of [
    {},
    [],
    { a: '', b: ' ' },
    { ' lead': 1, 'a b': 2, 'trail ': 3 },
    { a: [1, 'x', null, { b: '' }] },
    'plain string',
    '',
    42,
    null,
    undefined,
  ]) {
    assert.equal(hasBlankFieldName(value), false, JSON.stringify(value));
  }
});

test('hasBlankFieldName tolerates cyclic references', () => {
  const value = { a: 1 };
  value.self = value;
  assert.equal(hasBlankFieldName(value), false);
});

const classes = [
  ['InMemory', InMemory],
  ['InMemoryDistributed', InMemoryDistributed],
  ['Persistent', Persistent],
  ['PersistentDistributed', PersistentDistributed],
];

async function withCapture(run) {
  const commands = [];
  const server = net.createServer((socket) => {
    socket.once('data', (data) => {
      commands.push(JSON.parse(data.toString().trim()));
      socket.end('{"status":true}\n');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    await run({ host: '127.0.0.1', port, username: 'owner', password: 'secret', useTls: false, pool: null });
    return commands;
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

for (const [name, Base] of classes) {
  test(`${name} write paths refuse blank field names before sending`, async () => {
    const commands = await withCapture(async (engine) => {
      class Ks extends Base {
        static store = 'orders';
        static keyspace = 'items';
      }
      Ks.connectEngine(engine);
      const bad = { a: [{ '': 2 }] };
      await assert.rejects(Ks.insertValue({ value: { '': 1 } }), MESSAGE);
      await assert.rejects(Ks.insertValue({ value: { a: { ' ': 1 } } }), MESSAGE);
      await assert.rejects(Ks.insertCustomKeyValue({ customKey: 'k', value: bad }), MESSAGE);
      await assert.rejects(Ks.updateValue({ key: '1', value: bad }), MESSAGE);
      await assert.rejects(Ks.updateValue({ customKey: 'k', value: { '\t': 1 } }), MESSAGE);
      await assert.rejects(Ks.insertBulk({ bulk: [{ a: 1 }, bad] }), MESSAGE);
      await assert.rejects(Ks.updateBulk({ bulkKeysValues: { 1: { a: 1 }, 2: bad } }), MESSAGE);
      await assert.rejects(Ks.updateBulk({ bulkCustomKeysValues: { k: { '\n': 1 } } }), MESSAGE);
    });
    assert.equal(commands.length, 0);
  });

  test(`${name} write paths still send empty-string values and padded names`, async () => {
    const commands = await withCapture(async (engine) => {
      class Ks extends Base {
        static store = 'orders';
        static keyspace = 'items';
      }
      Ks.connectEngine(engine);
      const ok = { a: '', b: ' ', ' lead': 1, 'a b': [{ c: '' }] };
      await Ks.insertValue({ value: ok });
      await Ks.insertCustomKeyValue({ customKey: 'k', value: ok });
      await Ks.updateValue({ key: '1', value: ok });
      await Ks.insertBulk({ bulk: [ok, ok] });
      await Ks.updateBulk({ bulkKeysValues: { 1: ok } });
    });
    assert.deepEqual(commands.map((c) => c.command), [
      'insert_value',
      'insert_custom_key_value',
      'update_value',
      'insert_bulk',
      'update_bulk',
    ]);
  });
}
