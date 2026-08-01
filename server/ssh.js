const { Client } = require('ssh2');
const db = require('./database');

// Per-server SSH connections
const connections = new Map();

function getKey(serverId) { return `ssh_${serverId}`; }

function connectSSH(server) {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    conn.on('ready', () => resolve(conn))
      .on('error', reject)
      .connect({
        host: server.vps.host,
        port: server.vps.port || 22,
        username: server.vps.username,
        password: server.vps.password,
        readyTimeout: 10000
      });
  });
}

async function getConnection(serverId) {
  const server = db.getServerById(serverId);
  if (!server || !server.vps.host) throw new Error('VPS not configured.');
  const key = getKey(serverId);
  if (connections.has(key)) {
    const existing = connections.get(key);
    // Test if still alive
    return existing;
  }
  const conn = await connectSSH(server);
  conn.on('close', () => connections.delete(key));
  conn.on('end', () => connections.delete(key));
  connections.set(key, conn);
  return conn;
}

async function testConnection(serverId) {
  const server = db.getServerById(serverId);
  if (!server || !server.vps.host) throw new Error('VPS not configured.');
  const conn = await connectSSH(server);
  conn.end();
  return true;
}

async function exec(serverId, command) {
  const conn = await getConnection(serverId);
  return new Promise((resolve, reject) => {
    conn.exec(command, (err, stream) => {
      if (err) return reject(err);
      let out = '';
      let errOut = '';
      stream.on('data', d => out += d.toString());
      stream.stderr.on('data', d => errOut += d.toString());
      stream.on('close', () => resolve({ stdout: out, stderr: errOut }));
    });
  });
}

async function startConsoleStream(serverId, socket, io) {
  const server = db.getServerById(serverId);
  if (!server || !server.vps.host) {
    socket.emit('console_data', '\r\n\x1b[31m[ERROR] VPS not configured. Go to Settings to add your VPS details.\x1b[0m\r\n');
    return;
  }
  
  socket.join(serverId);
  
  const key = getKey(serverId) + '_stream';
  if (connections.has(key)) {
      // If stream already exists, just attach this socket's input
      const stream = connections.get(key);
      socket.on('console_input', (data) => stream.write(data));
      return; // Output is already broadcasting to the room!
  }

  try {
    const conn = await connectSSH(server);
    conn.shell({ term: 'xterm-color', cols: 220, rows: 50 }, (err, stream) => {
      if (err) {
        socket.emit('console_data', `\r\n\x1b[31m[ERROR] ${err.message}\x1b[0m\r\n`);
        return;
      }
      
      connections.set(key, stream);
      
      const tmuxCmd = `tmux attach-session -t mc-server 2>/dev/null || echo "No active server session. Use Start Server to begin."\n`;
      stream.write(tmuxCmd);

      // Broadcast output to all sockets in the server room
      stream.on('data', data => io.to(serverId).emit('console_data', data.toString()));
      stream.stderr.on('data', data => io.to(serverId).emit('console_data', data.toString()));

      socket.on('console_input', (data) => stream.write(data));

      stream.on('close', () => { connections.delete(key); conn.end(); });
      socket.on('close_console', () => { socket.leave(serverId); });
    });
  } catch (err) {
    socket.emit('console_data', `\r\n\x1b[31m[ERROR] SSH connection failed: ${err.message}\x1b[0m\r\n`);
  }
}

async function serverAction(serverId, action) {
  const server = db.getServerById(serverId);
  if (!server) throw new Error('Server not found.');

  const cmd = server.vps.startCommand || 'java -Xmx4G -jar server.jar nogui';
  const path = server.vps.serverPath || '/home/minecraft/server';

  const commands = {
    start: `tmux new-session -d -s mc-server "cd ${path} && ${cmd}" 2>/dev/null || echo "Session already exists"`,
    stop: `tmux send-keys -t mc-server "stop" Enter`,
    restart: `tmux send-keys -t mc-server "stop" Enter && sleep 8 && tmux new-session -d -s mc-server "cd ${path} && ${cmd}" 2>/dev/null || true`
  };

  if (!commands[action]) throw new Error('Invalid action.');
  return exec(serverId, commands[action]);
}

async function getStatus(serverId) {
  try {
    const r = await exec(serverId, 'tmux list-sessions 2>/dev/null | grep mc-server | wc -l');
    const running = parseInt(r.stdout.trim()) > 0;

    let players = '0';
    let cpu = 'N/A';
    let ram = 'N/A';

    if (running) {
      try {
        const cpuRam = await exec(serverId, "ps aux --sort=-%mem | grep 'java' | grep -v grep | head -1 | awk '{print $3, $4}'");
        const parts = cpuRam.stdout.trim().split(' ');
        if (parts.length >= 2) { cpu = parts[0] + '%'; ram = parts[1] + '%'; }
      } catch (_) {}
    }

    const uptimeR = await exec(serverId, "uptime -p 2>/dev/null || echo 'N/A'");
    return { running, players, cpu, ram, uptime: uptimeR.stdout.trim() };
  } catch (err) {
    return { running: false, players: '0', cpu: 'N/A', ram: 'N/A', uptime: 'N/A', error: err.message };
  }
}

module.exports = { getConnection, testConnection, exec, startConsoleStream, serverAction, getStatus };
