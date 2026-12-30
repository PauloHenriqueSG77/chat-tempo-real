'use strict';

// Salas, usuários online e histórico em memória.
// Histórico limitado por sala: memória não cresce sem fim e nada
// sensível fica gravado em disco. Ao reiniciar o servidor, limpa.

const HISTORY_LIMIT = 100;

class ChatRooms {
  constructor({ historyLimit = HISTORY_LIMIT } = {}) {
    this.historyLimit = historyLimit;
    this.rooms = new Map(); // sala -> { members: Map<id, nome>, history: [] }
  }

  room(name) {
    if (!this.rooms.has(name)) {
      this.rooms.set(name, { members: new Map(), history: [] });
    }
    return this.rooms.get(name);
  }

  join(roomName, memberId, displayName) {
    const room = this.room(roomName);
    room.members.set(memberId, displayName);
    return { online: this.online(roomName), history: [...room.history] };
  }

  leave(roomName, memberId) {
    const room = this.rooms.get(roomName);
    if (!room) return { online: [] };
    room.members.delete(memberId);
    const online = this.online(roomName);
    if (room.members.size === 0 && room.history.length === 0) {
      this.rooms.delete(roomName);
    }
    return { online };
  }

  online(roomName) {
    const room = this.rooms.get(roomName);
    if (!room) return [];
    return [...room.members.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }

  isMember(roomName, memberId) {
    const room = this.rooms.get(roomName);
    return Boolean(room && room.members.has(memberId));
  }

  addMessage(roomName, message) {
    const room = this.room(roomName);
    room.history.push(message);
    if (room.history.length > this.historyLimit) {
      room.history.splice(0, room.history.length - this.historyLimit);
    }
    return message;
  }

  history(roomName) {
    const room = this.rooms.get(roomName);
    return room ? [...room.history] : [];
  }
}

module.exports = { ChatRooms, HISTORY_LIMIT };
