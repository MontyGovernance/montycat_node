import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';

import { Persistent } from '../dist/core/persistent.js';

const STARTED = '{"status":true,"message":"Subscription started","payload":null,"error":null}\n';

/** Stub subscription server; `onSubscribed` receives each subscriber's socket. */
async function stub(t, onSubscribed = () => {}) {
  const server = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.once('data', () => {
      socket.write(STARTED);
      onSubscribed(socket);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return server.address().port;
}

/** A keyspace whose subscription port is `port`. */
function keyspaceOn(port) {
  return class extends Persistent {
    static keyspace = 'k';
    static store = 's';
    static host = '127.0.0.1';
    static port = port - 1;
    static username = 'u';
    static password = 'p';
  };
}

const within = (promise, ms = 5000) => {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

test('a subscription has no inactivity timeout', async (t) => {
  const port = await stub(t);
  const timeouts = [];
  const original = net.Socket.prototype.setTimeout;
  t.mock.method(net.Socket.prototype, 'setTimeout', function (ms, ...rest) {
    timeouts.push(ms);
    return original.call(this, ms, ...rest);
  });

  let started;
  const ready = new Promise((resolve) => { started = resolve; });
  const handle = await keyspaceOn(port).subscribe({ callback: started });
  await within(ready);
  handle.stop();

  assert.deepEqual(timeouts.filter((ms) => ms > 0), []);
});

test('onClose reports a connection the server closed', async (t) => {
  const port = await stub(t, (socket) => socket.end());
  const reason = await within(new Promise((resolve) => {
    keyspaceOn(port).subscribe({ callback: () => {}, onClose: resolve });
  }));
  assert.equal(reason, 'Connection closed by the server');
});

test('onClose carries the error the server sent before closing', async (t) => {
  const port = await stub(t, (socket) => {
    socket.end('{"status":false,"message":null,"payload":null,"error":"Subscription closed: too slow"}\n');
  });
  const events = [];
  const reason = await within(new Promise((resolve) => {
    keyspaceOn(port).subscribe({ callback: (event) => events.push(event), onClose: resolve });
  }));
  assert.equal(reason, 'Subscription closed: too slow');
  assert.equal(events.length, 2);
});

test('stop() does not call onClose', async (t) => {
  let disconnected;
  const gone = new Promise((resolve) => { disconnected = resolve; });
  const port = await stub(t, (socket) => socket.on('close', disconnected));
  let closes = 0;
  let started;
  const ready = new Promise((resolve) => { started = resolve; });
  const handle = await keyspaceOn(port).subscribe({ callback: started, onClose: () => { closes += 1; } });
  await within(ready);
  handle.stop();
  await within(gone);
  assert.equal(closes, 0);
});

test('a refused connection resolves with an error instead of ending the process', async (t) => {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));

  const result = await within(keyspaceOn(port).subscribe({ callback: () => {} }));
  assert.match(String(result), /^Connection error: .*ECONNREFUSED/);
});
