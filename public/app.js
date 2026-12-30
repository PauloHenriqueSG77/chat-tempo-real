'use strict';

// Frontend simples. Toda saída de usuário entra com textContent:
// nunca innerHTML com texto de outra pessoa (barreira contra XSS).

const nameInput = document.querySelector('#name');
const roomInput = document.querySelector('#room');
const joinButton = document.querySelector('#join');
const statusEl = document.querySelector('#status');
const onlineEl = document.querySelector('#online');
const onlineCountEl = document.querySelector('#online-count');
const messagesEl = document.querySelector('#messages');
const textInput = document.querySelector('#text');
const sendButton = document.querySelector('#send');

let socket = null;
let myName = '';
let myRoom = '';

function setStatus(text) {
  statusEl.textContent = text;
}

function setComposerEnabled(enabled) {
  textInput.disabled = !enabled;
  sendButton.disabled = !enabled;
  if (enabled) textInput.focus();
}

function scrollToEnd() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function addSystem(text) {
  const el = document.createElement('div');
  el.className = 'system';
  el.textContent = text;
  messagesEl.append(el);
  scrollToEnd();
}

function addMessage(message) {
  const article = document.createElement('article');
  article.className = message.name === myName ? 'message mine' : 'message';

  const header = document.createElement('header');
  const author = document.createElement('strong');
  author.textContent = message.name;
  const time = document.createElement('time');
  time.dateTime = message.at;
  time.textContent = new Date(message.at).toLocaleTimeString('pt-BR', {
    hour: '2-digit', minute: '2-digit',
  });
  header.append(author, time);

  const body = document.createElement('p');
  body.textContent = message.text;

  article.append(header, body);
  messagesEl.append(article);
  scrollToEnd();
}

function renderOnline(online) {
  onlineEl.replaceChildren();
  onlineCountEl.textContent = String(online.length);
  for (const name of online) {
    const item = document.createElement('li');
    item.textContent = name;
    onlineEl.append(item);
  }
}

function handleServerMessage(data) {
  if (data.type === 'joined') {
    myName = data.name;
    myRoom = data.room;
    messagesEl.replaceChildren();
    for (const message of data.history) addMessage(message);
    renderOnline(data.online);
    setStatus(`Conectado na sala “${data.room}” como ${data.name}.`);
    setComposerEnabled(true);
    addSystem(`Você entrou na sala ${data.room}.`);
  } else if (data.type === 'message') {
    addMessage(data.message);
  } else if (data.type === 'presence' && data.room === myRoom) {
    renderOnline(data.online);
  } else if (data.type === 'system' && data.room === myRoom) {
    addSystem(data.text);
  } else if (data.type === 'error') {
    setStatus(data.message);
  }
}

function connectAndJoin() {
  const name = nameInput.value.trim();
  const room = roomInput.value.trim().toLowerCase();
  if (name.length < 2) { setStatus('Digite um apelido com pelo menos 2 letras.'); return; }
  if (room.length < 2) { setStatus('Digite uma sala com pelo menos 2 letras.'); return; }

  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: 'join', name, room }));
    return;
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
  setStatus('Conectando…');

  socket.addEventListener('open', () => {
    socket.send(JSON.stringify({ type: 'join', name, room }));
  });
  socket.addEventListener('message', (event) => {
    try {
      handleServerMessage(JSON.parse(event.data));
    } catch {
      setStatus('Resposta inválida do servidor.');
    }
  });
  socket.addEventListener('close', () => {
    setStatus('Desconectado. Clique em Entrar para reconectar.');
    setComposerEnabled(false);
    renderOnline([]);
  });
  socket.addEventListener('error', () => {
    setStatus('Não foi possível conectar.');
  });
}

function sendMessage() {
  const text = textInput.value.trim();
  if (!text || !socket || socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify({ type: 'message', text }));
  textInput.value = '';
  textInput.focus();
}

joinButton.addEventListener('click', connectAndJoin);
sendButton.addEventListener('click', sendMessage);
textInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') sendMessage();
});
nameInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') connectAndJoin();
});
roomInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') connectAndJoin();
});
