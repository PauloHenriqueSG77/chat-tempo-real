'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');

const { validateName, validateRoom, validateMessage, escapeHtml } = require('../src/validation');
const { RateLimiter } = require('../src/rate-limit');
const { ChatRooms } = require('../src/chat-rooms');
const { FrameParser, encodeFrame, OPCODES } = require('../src/websocket');
const { createChatServer, parseAllowedOrigins } = require('../src/server');

test('validação aceita entrada boa e recusa abuso', () => {
  assert.deepEqual(validateName('  Paulo   H '), { ok: true, value: 'Paulo H' });
  assert.equal(validateName('P').ok, false);
  assert.equal(validateName('x'.repeat(31)).ok, false);
  assert.equal(validateName(42).ok, false);

  assert.deepEqual(validateRoom(' Dados '), { ok: true, value: 'dados' });
  assert.equal(validateRoom('../etc').ok, false);
  assert.equal(validateRoom('sala<script>').ok, false);

  assert.equal(validateMessage('olá').ok, true);
  assert.equal(validateMessage('   ').ok, false);
  assert.equal(validateMessage('x'.repeat(501)).ok, false);
  assert.equal(validateMessage('oi\u0000tchau').ok, false);
});

test('escapeHtml neutraliza marcação', () => {
  assert.equal(
    escapeHtml('<script>alert("x")</script>'),
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
  );
  assert.equal(escapeHtml("a & b 'c'"), 'a &amp; b &#39;c&#39;');
});

test('rate limit corta flood e libera depois da janela', () => {
  const limiter = new RateLimiter({ maxEvents: 3, windowMs: 1000 });
  assert.equal(limiter.tryAcquire(0), true);
  assert.equal(limiter.tryAcquire(100), true);
  assert.equal(limiter.tryAcquire(200), true);
  assert.equal(limiter.tryAcquire(300), false);
  assert.equal(limiter.tryAcquire(1201), true);
});

test('salas isolam membros e histórico tem teto', () => {
  const rooms = new ChatRooms({ historyLimit: 2 });
  rooms.join('geral', '1', 'Paulo');
  rooms.join('dados', '2', 'Rose');
  assert.deepEqual(rooms.online('geral'), ['Paulo']);
  assert.deepEqual(rooms.online('dados'), ['Rose']);
  assert.equal(rooms.isMember('geral', '2'), false);

  rooms.addMessage('geral', { text: 'um' });
  rooms.addMessage('geral', { text: 'dois' });
  rooms.addMessage('geral', { text: 'três' });
  assert.deepEqual(rooms.history('geral').map((m) => m.text), ['dois', 'três']);
  assert.deepEqual(rooms.history('dados'), []);
});

test('frames mascarados do cliente são lidos e payload grande é recusado', () => {
  const parser = new FrameParser({ requireMask: true, maxPayload: 1024 });
  const events = parser.push(Buffer.concat([
    encodeFrame(OPCODES.TEXT, 'olá', { mask: true }),
    encodeFrame(OPCODES.PING, '', { mask: true }),
  ]));
  assert.equal(events[0].payload.toString('utf8'), 'olá');
  assert.equal(events[1].opcode, OPCODES.PING);

  assert.throws(
    () => new FrameParser({ requireMask: true }).push(encodeFrame(OPCODES.TEXT, 'sem máscara')),
    /máscara/,
  );
  assert.throws(
    () => new FrameParser({ requireMask: true, maxPayload: 4 })
      .push(encodeFrame(OPCODES.TEXT, '12345', { mask: true })),
    /grande/,
  );
});

// Cliente WebSocket mínimo para o teste de integração, sem dependência.
class TestClient {
  constructor(port, origin = null) {
    this.port = port;
    this.origin = origin;
    this.messages = [];
    this.waiters = [];
    this.parser = new FrameParser({ requireMask: false, maxPayload: 65_536 });
  }

  connect() {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      this.socket = net.connect(this.port, '127.0.0.1', () => {
        this.socket.write([
          'GET /ws HTTP/1.1',
          `Host: 127.0.0.1:${this.port}`,
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${key}`,
          'Sec-WebSocket-Version: 13',
          ...(this.origin ? [`Origin: ${this.origin}`] : []),
          '',
          '',
        ].join('\r\n'));
      });
      let handshake = Buffer.alloc(0);
      let upgraded = false;
      this.socket.on('data', (chunk) => {
        if (!upgraded) {
          handshake = Buffer.concat([handshake, chunk]);
          const split = handshake.indexOf('\r\n\r\n');
          if (split === -1) return;
          const head = handshake.subarray(0, split).toString('utf8');
          this.handshakeHead = head;
          if (!/101 Switching Protocols/.test(head)) { resolve(); return; }
          upgraded = true;
          resolve();
          const rest = handshake.subarray(split + 4);
          if (rest.length) this.onFrames(rest);
          return;
        }
        this.onFrames(chunk);
      });
      this.socket.on('error', reject);
    });
  }

  onFrames(chunk) {
    for (const event of this.parser.push(chunk)) {
      if (event.opcode !== OPCODES.TEXT) continue;
      const message = JSON.parse(event.payload.toString('utf8'));
      this.messages.push(message);
      this.waiters = this.waiters.filter(({ predicate, resolve }) => {
        if (!predicate(message)) return true;
        resolve(message);
        return false;
      });
    }
  }

  send(value) {
    this.socket.write(encodeFrame(OPCODES.TEXT, JSON.stringify(value), { mask: true }));
  }

  waitFor(predicate, timeoutMs = 3000) {
    const existing = this.messages.find(predicate);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Tempo esgotado esperando mensagem.')), timeoutMs);
      this.waiters.push({
        predicate,
        resolve: (message) => { clearTimeout(timer); resolve(message); },
      });
    });
  }

  close() {
    if (this.socket) this.socket.destroy();
  }
}

async function startServer(options) {
  const { httpServer } = createChatServer(options);
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  return { httpServer, port: httpServer.address().port };
}

function get(port, path) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path }, (response) => {
      let body = '';
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
    }).on('error', reject);
  });
}

test('integração: salas, online, histórico e isolamento', async (t) => {
  const { httpServer, port } = await startServer();
  const ana = new TestClient(port);
  const bia = new TestClient(port);
  const caio = new TestClient(port);
  t.after(() => {
    ana.close(); bia.close(); caio.close();
    httpServer.close();
  });

  await Promise.all([ana.connect(), bia.connect(), caio.connect()]);
  ana.send({ type: 'join', name: 'Ana', room: 'geral' });
  bia.send({ type: 'join', name: 'Bia', room: 'geral' });
  caio.send({ type: 'join', name: 'Caio', room: 'dados' });

  const joinedAna = await ana.waitFor((m) => m.type === 'joined');
  assert.equal(joinedAna.room, 'geral');
  await bia.waitFor((m) => m.type === 'joined');
  await ana.waitFor((m) => m.type === 'presence' && m.online.includes('Bia'));

  const payload = '<img src=x onerror=alert(1)>';
  ana.send({ type: 'message', text: payload });
  const received = await bia.waitFor((m) => m.type === 'message');
  // O texto viaja como dado; quem neutraliza é a exibição com textContent.
  assert.equal(received.message.text, payload);
  assert.equal(received.message.name, 'Ana');

  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(caio.messages.some((m) => m.type === 'message'), false);

  // Quem entra depois recebe o histórico da sala.
  const duda = new TestClient(port);
  t.after(() => duda.close());
  await duda.connect();
  duda.send({ type: 'join', name: 'Duda', room: 'geral' });
  const joinedDuda = await duda.waitFor((m) => m.type === 'joined');
  assert.equal(joinedDuda.history.length, 1);
  assert.deepEqual(joinedDuda.online, ['Ana', 'Bia', 'Duda']);

  // Entrada inválida recebe erro genérico, sem derrubar a conexão.
  duda.send({ type: 'message', text: 'x'.repeat(501) });
  const error = await duda.waitFor((m) => m.type === 'error');
  assert.equal(error.message, 'Mensagem inválida.');
});

test('integração: rate limit responde erro sem desconectar', async (t) => {
  const { httpServer, port } = await startServer({
    rateLimit: { maxEvents: 3, windowMs: 10_000 },
  });
  const client = new TestClient(port);
  t.after(() => { client.close(); httpServer.close(); });

  await client.connect();
  client.send({ type: 'join', name: 'Ana', room: 'geral' });
  await client.waitFor((m) => m.type === 'joined');
  client.send({ type: 'message', text: 'um' });
  client.send({ type: 'message', text: 'dois' });
  client.send({ type: 'message', text: 'três' });
  const error = await client.waitFor((m) => m.type === 'error');
  assert.match(error.message, /Muitas mensagens/);
});

test('HTTP serve só a lista fechada, com cabeçalhos de segurança', async (t) => {
  const { httpServer, port } = await startServer();
  t.after(() => httpServer.close());

  const home = await get(port, '/');
  assert.equal(home.status, 200);
  assert.match(home.body, /Chat em tempo real/);
  assert.match(home.headers['content-security-policy'], /default-src 'self'/);
  assert.equal(home.headers['x-content-type-options'], 'nosniff');

  const traversal = await get(port, '/../src/server.js');
  assert.equal(traversal.status, 404);
  const unknown = await get(port, '/admin');
  assert.equal(unknown.status, 404);
  const health = await get(port, '/health');
  assert.deepEqual(JSON.parse(health.body), { ok: true, service: 'chat-tempo-real' });
});

test('CORS e origem: portfólio entra, origem estranha não', async (t) => {
  assert.deepEqual(parseAllowedOrigins(''), ['https://paulohenriquesg77.github.io']);
  assert.deepEqual(parseAllowedOrigins('https://a.example, https://b.example'),
    ['https://a.example', 'https://b.example']);

  const { httpServer, port } = await startServer();
  t.after(() => httpServer.close());

  const health = await new Promise((resolve, reject) => {
    http.get({
      host: '127.0.0.1', port, path: '/health',
      headers: { Origin: 'https://paulohenriquesg77.github.io' },
    }, (response) => {
      response.resume();
      response.on('end', () => resolve(response));
    }).on('error', reject);
  });
  assert.equal(health.headers['access-control-allow-origin'], 'https://paulohenriquesg77.github.io');

  const allowed = new TestClient(port, 'https://paulohenriquesg77.github.io');
  const denied = new TestClient(port, 'https://site-estranho.example');
  t.after(() => { allowed.close(); denied.close(); });
  await allowed.connect();
  assert.match(allowed.handshakeHead, /101 Switching Protocols/);
  await denied.connect();
  assert.match(denied.handshakeHead, /403 Forbidden/);
});
