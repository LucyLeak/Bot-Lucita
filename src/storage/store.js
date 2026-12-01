'use strict';
/* Fachada única do armazenamento.
 * DATABASE_URL seleciona Postgres para os dados multi-servidor; sem ela, usa JSON/JSONL local.
 * A interface é validada aqui para evitar falhas tardias dentro de comandos/eventos.
 */
const { createLocalStore } = require('./store-local');

const REQUIRED_METHODS = [
  'init', 'close',
  'getGuild', 'upsertGuild', 'listGuilds',
  'listStaff', 'setStaff', 'delStaff',
  'getProvider', 'setProvider', 'delProvider',
  'getGuildDb', 'setGuildDb', 'delGuildDb',
  'bumpUsage',
  'logMessage', 'markMessage', 'userMessages', 'recentChannel', 'searchMessages',
  'purgeOld', 'deleteUserData',
  'addFact', 'listFacts', 'delFact',
  'createCase', 'listCases', 'getCase', 'revertCase', 'logEvent',
  'listCommands', 'getCommand', 'upsertCommand', 'patchCommand', 'delCommand'
];

function validateStore(store) {
  const missing = REQUIRED_METHODS.filter(name => !store || typeof store[name] !== 'function');
  if (missing.length) throw new Error(`armazenamento incompatível; faltam métodos: ${missing.join(', ')}`);
  if (!store.kind) throw new Error('armazenamento incompatível: propriedade kind ausente');
  return store;
}

function makeLifecycleIdempotent(store) {
  const initRaw = store.init.bind(store);
  const closeRaw = store.close.bind(store);
  let initPromise = null;
  let closePromise = null;

  store.init = () => {
    if (closePromise) return Promise.reject(new Error('armazenamento já está encerrando'));
    if (!initPromise) initPromise = Promise.resolve().then(initRaw);
    return initPromise;
  };
  store.close = () => {
    if (!closePromise) {
      closePromise = Promise.resolve(initPromise).catch(() => {}).then(closeRaw);
    }
    return closePromise;
  };
  return store;
}

function createStore({ dir, env = process.env, vault = null, log = () => {} }) {
  let backend;
  if (env.DATABASE_URL) {
    const { createPgStore } = require('./store-pg'); // carrega pg somente quando PostgreSQL foi selecionado
    backend = createPgStore({ url: env.DATABASE_URL, dataUrl: env.DATA_DATABASE_URL || null, vault, log });
  } else {
    backend = createLocalStore(dir);
  }
  return makeLifecycleIdempotent(validateStore(backend));
}

module.exports = { createStore, REQUIRED_METHODS, validateStore };
