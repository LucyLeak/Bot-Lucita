'use strict';

// Junta os comandos públicos em um único registro, sem sobrescrever definições por nome.
function buildCommandRegistry(groups, log = () => {}) {
  const result = [];
  const byName = new Map();

  for (const [groupName, commands] of Object.entries(groups || {})) {
    for (const command of Array.isArray(commands) ? commands : []) {
      if (!command || typeof command.name !== 'string' || !command.name.trim()) {
        log(`[commands] definição inválida ignorada no grupo ${groupName}`);
        continue;
      }
      const previous = byName.get(command.name);
      if (previous) {
        const same = JSON.stringify(previous.command) === JSON.stringify(command);
        if (same) continue;
        throw new Error(`comando slash duplicado: /${command.name} (grupos ${previous.group} e ${groupName})`);
      }
      const copy = JSON.parse(JSON.stringify(command));
      byName.set(command.name, { group: groupName, command: copy });
      result.push(copy);
    }
  }

  return result;
}

module.exports = { buildCommandRegistry };
