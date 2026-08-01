const { Rcon } = require('rcon-client');
const db = require('./database');

async function sendCommand(serverId, command) {
  const server = db.getServerById(serverId);
  if (!server) throw new Error('Server not found.');
  if (!server.vps.host || !server.vps.rconPassword) throw new Error('RCON is not configured (missing host or password).');

  let rcon;
  try {
    rcon = await Rcon.connect({
      host: server.vps.host,
      port: server.vps.rconPort || 25575,
      password: server.vps.rconPassword
    });
    const response = await rcon.send(command);
    return response;
  } finally {
    if (rcon) rcon.end();
  }
}

module.exports = { sendCommand };
