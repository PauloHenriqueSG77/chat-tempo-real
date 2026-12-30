'use strict';

// Limite básico de requisições por conexão (janela deslizante simples).
// Protege contra flood de mensagens sem precisar de biblioteca externa.
class RateLimiter {
  constructor({ maxEvents = 20, windowMs = 10_000 } = {}) {
    this.maxEvents = maxEvents;
    this.windowMs = windowMs;
    this.events = [];
  }

  // Registra um evento e diz se ele pode passar.
  tryAcquire(now = Date.now()) {
    const cutoff = now - this.windowMs;
    this.events = this.events.filter((at) => at > cutoff);
    if (this.events.length >= this.maxEvents) return false;
    this.events.push(now);
    return true;
  }
}

module.exports = { RateLimiter };
