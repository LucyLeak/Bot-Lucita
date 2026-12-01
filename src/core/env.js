'use strict';

// Carrega variáveis de um arquivo .env sem sobrescrever variáveis já fornecidas pelo processo.
function loadEnvFile(file) {
  const fs = require('fs');
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      if (line.trim().startsWith('#')) continue;
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* arquivo .env opcional */ }
}

module.exports = { loadEnvFile };
