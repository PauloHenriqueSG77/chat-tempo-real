'use strict';

// Validação de entradas: tudo que vem do cliente é dado, nunca ordem.
// Cada função devolve { ok: true, value } ou { ok: false, error } com
// mensagem curta e genérica (sem vazar detalhe interno).

const LIMITS = Object.freeze({
  nameMin: 2,
  nameMax: 30,
  roomMin: 2,
  roomMax: 30,
  messageMax: 500,
});

// Nome de sala: letras, números, espaço, hífen e sublinhado.
const ROOM_PATTERN = /^[\p{L}\p{N} _-]+$/u;
// Caracteres de controle nunca entram em nome, sala ou mensagem.
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function cleanText(value) {
  return value.replace(/\s+/g, ' ').trim();
}

function validateName(value) {
  if (typeof value !== 'string') return { ok: false, error: 'Nome inválido.' };
  const name = cleanText(value);
  if (name.length < LIMITS.nameMin || name.length > LIMITS.nameMax) {
    return { ok: false, error: 'Nome inválido.' };
  }
  if (CONTROL_CHARS.test(name)) return { ok: false, error: 'Nome inválido.' };
  return { ok: true, value: name };
}

function validateRoom(value) {
  if (typeof value !== 'string') return { ok: false, error: 'Sala inválida.' };
  const room = cleanText(value).toLowerCase();
  if (room.length < LIMITS.roomMin || room.length > LIMITS.roomMax) {
    return { ok: false, error: 'Sala inválida.' };
  }
  if (!ROOM_PATTERN.test(room)) return { ok: false, error: 'Sala inválida.' };
  return { ok: true, value: room };
}

function validateMessage(value) {
  if (typeof value !== 'string') return { ok: false, error: 'Mensagem inválida.' };
  const text = value.trim();
  if (text.length === 0 || text.length > LIMITS.messageMax) {
    return { ok: false, error: 'Mensagem inválida.' };
  }
  if (CONTROL_CHARS.test(text)) return { ok: false, error: 'Mensagem inválida.' };
  return { ok: true, value: text };
}

// Escape para qualquer contexto HTML. O frontend usa textContent,
// mas a função existe e é testada como segunda barreira contra XSS.
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

module.exports = { LIMITS, validateName, validateRoom, validateMessage, escapeHtml };
