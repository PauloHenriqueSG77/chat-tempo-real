'use strict';

// Chat em tempo real — projeto de estudo.
// HTTP serve a página; WebSocket (/ws) carrega join, mensagem e presença.
// Sem login e sem segredo: nome é só apelido de exibição, não identidade.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { ChatRooms } = require('./chat-rooms');
const { RateLimiter } = require('./rate-limit');
const { validateName, validateRoom, validateMessage } = require('./validation');
const { attachWebSocketServer } = require('./websocket');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const STATIC_FILES = new Map([
  ['/', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/index.html', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/styles.css', { file: 'styles.css', type: 'text/css; charset=utf-8' }],
  ['/app.js', { file: 'app.js', type: 'text/javascript; charset=utf-8' }],
]);

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

const DEFAULT_ALLOWED_ORIGINS = ['https://paulohenriquesg77.github.io'];

function parseAllowedOrigins(value) {
  if (!value) return [...DEFAULT_ALLOWED_ORIGINS];
  return value.split(',').map((item) => item.trim()).filter(Boolean);
}

function createChatServer({
  rooms = new ChatRooms(),
  rateLimit = { maxEvents: 20, windowMs: 10_000 },
  maxConnections = 200,
  allowedOrigins = parseAllowedOrigins(process.env.ALLOWED_ORIGINS),
} = {}) {
  const members = new Map(); // id -> { connection, name, room }

  const httpServer = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    // CORS só para origens permitidas (portfólio), nunca curinga.
    const origin = request.headers.origin;
    const corsHeaders = origin && allowedOrigins.includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
      : {};

    if (url.pathname === '/health') {
      response.writeHead(200, { 'Content-Type': 'application/json', ...SECURITY_HEADERS, ...corsHeaders });
      response.end(JSON.stringify({ ok: true, service: 'chat-tempo-real' }));
      return;
    }

    // Lista fechada de arquivos: sem caminho livre, sem enumeração.
    const entry = request.method === 'GET' ? STATIC_FILES.get(url.pathname) : null;
    if (!entry) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      response.end('Não encontrado.');
      return;
    }
    fs.readFile(path.join(PUBLIC_DIR, entry.file), (error, content) => {
      if (error) {
        response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
        response.end('Erro interno.');
        return;
      }
      response.writeHead(200, { 'Content-Type': entry.type, ...SECURITY_HEADERS });
      response.end(content);
    });
  });

  function broadcast(roomName, payload, exceptId = null) {
    for (const [id, member] of members) {
      if (member.room === roomName && id !== exceptId) member.connection.sendJson(payload);
    }
  }

  function sendError(connection, message) {
    connection.sendJson({ type: 'error', message });
  }

  function handleJoin(member, data) {
    const name = validateName(data.name);
    const room = validateRoom(data.room);
    if (!name.ok) return sendError(member.connection, name.error);
    if (!room.ok) return sendError(member.connection, room.error);

    // Trocar de sala sai da anterior antes de entrar na nova.
    if (member.room) {
      const previous = member.room;
      const { online } = rooms.leave(previous, member.id);
      broadcast(previous, { type: 'presence', room: previous, online });
    }

    member.name = name.value;
    member.room = room.value;
    const { online, history } = rooms.join(room.value, member.id, name.value);

    member.connection.sendJson({
      type: 'joined', room: room.value, name: name.value, online, history,
    });
    broadcast(room.value, { type: 'presence', room: room.value, online }, member.id);
    broadcast(room.value, {
      type: 'system', room: room.value, text: `${name.value} entrou na sala.`,
    }, member.id);
    return undefined;
  }

  function handleMessage(member, data) {
    if (!member.room || !rooms.isMember(member.room, member.id)) {
      return sendError(member.connection, 'Entre em uma sala primeiro.');
    }
    const text = validateMessage(data.text);
    if (!text.ok) return sendError(member.connection, text.error);

    const message = {
      id: crypto.randomUUID(),
      room: member.room,
      name: member.name,
      text: text.value,
      at: new Date().toISOString(),
    };
    rooms.addMessage(member.room, message);
    broadcast(member.room, { type: 'message', message });
    return undefined;
  }

  attachWebSocketServer(httpServer, {
    maxPayload: 16_384,
    allowedOrigins,
    onConnection(connection) {
      if (members.size >= maxConnections) {
        sendError(connection, 'Servidor cheio. Tente de novo em instantes.');
        connection.close(1013);
        return;
      }

      const member = {
        id: crypto.randomUUID(), connection, name: null, room: null,
      };
      const limiter = new RateLimiter(rateLimit);
      members.set(member.id, member);

      connection.on('message', (raw) => {
        if (!limiter.tryAcquire()) {
          sendError(connection, 'Muitas mensagens. Aguarde alguns segundos.');
          return;
        }
        let data;
        try {
          data = JSON.parse(raw);
        } catch {
          sendError(connection, 'Formato inválido.');
          return;
        }
        if (!data || typeof data !== 'object') {
          sendError(connection, 'Formato inválido.');
          return;
        }
        if (data.type === 'join') handleJoin(member, data);
        else if (data.type === 'message') handleMessage(member, data);
        else sendError(connection, 'Tipo desconhecido.');
      });

      connection.on('close', () => {
        members.delete(member.id);
        if (member.room) {
          const { online } = rooms.leave(member.room, member.id);
          broadcast(member.room, { type: 'presence', room: member.room, online });
          if (member.name) {
            broadcast(member.room, {
              type: 'system', room: member.room, text: `${member.name} saiu da sala.`,
            });
          }
        }
      });
    },
  });

  // Heartbeat: conexão morta não fica ocupando vaga nem lista online.
  const heartbeat = setInterval(() => {
    for (const member of members.values()) {
      if (!member.connection.alive) {
        member.connection.terminate();
      } else {
        member.connection.alive = false;
        member.connection.ping();
      }
    }
  }, 30_000);
  heartbeat.unref();
  httpServer.on('close', () => clearInterval(heartbeat));

  return { httpServer, rooms, members };
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  // Hospedagem (Render/Railway) injeta PORT e exige ouvir em 0.0.0.0.
  const host = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
  const { httpServer } = createChatServer();
  httpServer.listen(port, host, () => {
    console.log(`Chat em tempo real em http://${host}:${port}`);
  });
}

module.exports = { createChatServer, parseAllowedOrigins, DEFAULT_ALLOWED_ORIGINS };
