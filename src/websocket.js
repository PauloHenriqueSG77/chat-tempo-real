'use strict';

// Servidor WebSocket mínimo (RFC 6455) só com módulos nativos do Node.
// Sem dependência externa: handshake, frames de texto, ping/pong e close.
// Limites duros de tamanho e máscara obrigatória do cliente fazem parte
// dos parâmetros de segurança do projeto.

const crypto = require('node:crypto');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OPCODES = Object.freeze({ CONTINUATION: 0, TEXT: 1, BINARY: 2, CLOSE: 8, PING: 9, PONG: 10 });

function acceptKey(key) {
  return crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
}

function encodeFrame(opcode, payload, { mask = false } = {}) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  const maskBit = mask ? 0x80 : 0;
  let header;
  if (data.length < 126) {
    header = Buffer.from([0x80 | opcode, maskBit | data.length]);
  } else if (data.length <= 0xffff) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = maskBit | 126;
    header.writeUInt16BE(data.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = maskBit | 127;
    header.writeBigUInt64BE(BigInt(data.length), 2);
  }
  if (!mask) return Buffer.concat([header, data]);

  const maskKey = crypto.randomBytes(4);
  const masked = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 1) masked[i] = data[i] ^ maskKey[i % 4];
  return Buffer.concat([header, maskKey, masked]);
}

// Parser incremental: recebe pedaços do socket e emite mensagens completas.
class FrameParser {
  constructor({ maxPayload = 16_384, requireMask = true } = {}) {
    this.maxPayload = maxPayload;
    this.requireMask = requireMask;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = null;
  }

  push(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const events = [];

    for (;;) {
      const frame = this.readFrame();
      if (!frame) break;
      const { fin, opcode, payload } = frame;

      if (opcode >= 8) { // controle: close, ping, pong (nunca fragmentado)
        if (!fin || payload.length > 125) throw protocolError('Frame de controle inválido.');
        events.push({ opcode, payload });
        continue;
      }
      if (opcode === OPCODES.CONTINUATION) {
        if (this.fragmentOpcode === null) throw protocolError('Continuação sem início.');
        this.fragments.push(payload);
      } else {
        if (this.fragmentOpcode !== null) throw protocolError('Mensagem fragmentada incompleta.');
        this.fragmentOpcode = opcode;
        this.fragments = [payload];
      }
      const total = this.fragments.reduce((sum, part) => sum + part.length, 0);
      if (total > this.maxPayload) throw payloadTooLarge();
      if (fin) {
        events.push({ opcode: this.fragmentOpcode, payload: Buffer.concat(this.fragments) });
        this.fragments = [];
        this.fragmentOpcode = null;
      }
    }
    return events;
  }

  readFrame() {
    const buf = this.buffer;
    if (buf.length < 2) return null;
    const fin = (buf[0] & 0x80) !== 0;
    const opcode = buf[0] & 0x0f;
    const masked = (buf[1] & 0x80) !== 0;
    let length = buf[1] & 0x7f;
    let offset = 2;

    if (this.requireMask && !masked) throw protocolError('Cliente sem máscara.');
    if (length === 126) {
      if (buf.length < offset + 2) return null;
      length = buf.readUInt16BE(offset);
      offset += 2;
    } else if (length === 127) {
      if (buf.length < offset + 8) return null;
      const bigLength = buf.readBigUInt64BE(offset);
      if (bigLength > BigInt(this.maxPayload)) throw payloadTooLarge();
      length = Number(bigLength);
      offset += 8;
    }
    if (length > this.maxPayload) throw payloadTooLarge();

    let maskKey = null;
    if (masked) {
      if (buf.length < offset + 4) return null;
      maskKey = buf.subarray(offset, offset + 4);
      offset += 4;
    }
    if (buf.length < offset + length) return null;

    const payload = Buffer.from(buf.subarray(offset, offset + length));
    if (maskKey) {
      for (let i = 0; i < payload.length; i += 1) payload[i] ^= maskKey[i % 4];
    }
    this.buffer = buf.subarray(offset + length);
    return { fin, opcode, payload };
  }
}

function protocolError(message) {
  const error = new Error(message);
  error.closeCode = 1002;
  return error;
}

function payloadTooLarge() {
  const error = new Error('Mensagem grande demais.');
  error.closeCode = 1009;
  return error;
}

class WebSocketConnection {
  constructor(socket, { maxPayload = 16_384 } = {}) {
    this.socket = socket;
    this.parser = new FrameParser({ maxPayload, requireMask: true });
    this.handlers = { message: [], close: [] };
    this.closed = false;
    this.alive = true;

    socket.on('data', (chunk) => this.onData(chunk));
    socket.on('close', () => this.emitClose());
    socket.on('error', () => this.emitClose());
  }

  on(event, handler) {
    this.handlers[event].push(handler);
  }

  onData(chunk) {
    let events;
    try {
      events = this.parser.push(chunk);
    } catch (error) {
      this.close(error.closeCode || 1002);
      return;
    }
    for (const { opcode, payload } of events) {
      if (opcode === OPCODES.TEXT) {
        for (const handler of this.handlers.message) handler(payload.toString('utf8'));
      } else if (opcode === OPCODES.PING) {
        this.sendFrame(OPCODES.PONG, payload);
      } else if (opcode === OPCODES.PONG) {
        this.alive = true;
      } else if (opcode === OPCODES.CLOSE) {
        this.close(1000);
      } else {
        this.close(1003); // binário não é aceito neste chat
      }
    }
  }

  sendFrame(opcode, payload) {
    if (!this.closed && this.socket.writable) this.socket.write(encodeFrame(opcode, payload));
  }

  sendJson(value) {
    this.sendFrame(OPCODES.TEXT, JSON.stringify(value));
  }

  ping() {
    this.sendFrame(OPCODES.PING, Buffer.alloc(0));
  }

  close(code = 1000) {
    if (this.closed) return;
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(code, 0);
    this.sendFrame(OPCODES.CLOSE, payload);
    this.socket.end();
    this.emitClose();
  }

  terminate() {
    this.socket.destroy();
    this.emitClose();
  }

  emitClose() {
    if (this.closed) return;
    this.closed = true;
    for (const handler of this.handlers.close) handler();
  }
}

// Liga o upgrade HTTP -> WebSocket no caminho /ws.
function attachWebSocketServer(httpServer, { onConnection, maxPayload = 16_384, allowedOrigins = [] } = {}) {
  httpServer.on('upgrade', (request, socket) => {
    const reject = (status) => {
      socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };

    let url;
    try {
      url = new URL(request.url, 'http://localhost');
    } catch {
      reject('400 Bad Request');
      return;
    }
    if (url.pathname !== '/ws') { reject('404 Not Found'); return; }

    const key = request.headers['sec-websocket-key'];
    const version = request.headers['sec-websocket-version'];
    if (!key || version !== '13') { reject('400 Bad Request'); return; }

    // Origem cruzada só abre socket se estiver na lista permitida
    // (o portfólio no GitHub Pages) ou for a própria página do servidor.
    const origin = request.headers.origin;
    if (origin) {
      try {
        const sameHost = new URL(origin).host === request.headers.host;
        if (!sameHost && !allowedOrigins.includes(origin)) { reject('403 Forbidden'); return; }
      } catch {
        reject('403 Forbidden');
        return;
      }
    }

    socket.write([
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey(key)}`,
      '',
      '',
    ].join('\r\n'));
    socket.setNoDelay(true);

    const connection = new WebSocketConnection(socket, { maxPayload });
    onConnection(connection, request);
  });
}

module.exports = { OPCODES, FrameParser, encodeFrame, acceptKey, attachWebSocketServer };
