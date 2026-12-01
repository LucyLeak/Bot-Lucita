'use strict';
/* Escolhe o armazenamento: com DATABASE_URL no .env usa Postgres (store-pg.js); sem ela, arquivos locais (data/hub.json). */
const { createLocalStore } = require('./store-local');

function createStore({ dir, env = process.env, vault = null, log = () => {} }) {
  if (env.DATABASE_URL) {
    const { createPgStore } = require('./store-pg');       // só carrega o pacote "pg" se for usar
    return createPgStore({ url: env.DATABASE_URL, dataUrl: env.DATA_DATABASE_URL || null, vault, log });
  }
  return createLocalStore(dir);
}

module.exports = { createStore };
