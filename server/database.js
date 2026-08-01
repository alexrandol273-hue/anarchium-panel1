const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_PATH = path.join(__dirname, 'database.json');

const DEFAULT_DB = {
  users: [],
  servers: []
};

function load() {
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify(DEFAULT_DB, null, 2));
  }
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}

function save(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

function genId() {
  return crypto.randomUUID();
}

// ─── USERS ────────────────────────────────────────────────────────────────────
function getUsers() { return load().users; }

function getUserById(id) {
  return load().users.find(u => u.id === id) || null;
}

function getUserByUsername(username) {
  return load().users.find(u => u.username.toLowerCase() === username.toLowerCase()) || null;
}

function createUser(username, passwordHash) {
  const db = load();
  const user = {
    id: genId(),
    username,
    passwordHash,
    role: db.users.length === 0 ? 'admin' : 'user', // first user is admin
    theme: { preset: 'anarchium', accent: '#00ff88' },
    streamerMode: false,
    servers: [],
    createdAt: new Date().toISOString()
  };
  db.users.push(user);
  save(db);
  return user;
}

function updateUser(id, updates) {
  const db = load();
  const idx = db.users.findIndex(u => u.id === id);
  if (idx === -1) return null;
  db.users[idx] = { ...db.users[idx], ...updates };
  save(db);
  return db.users[idx];
}

// ─── SERVERS ──────────────────────────────────────────────────────────────────
function getServerById(id) {
  return load().servers.find(s => s.id === id) || null;
}

function getServersForUser(userId) {
  const db = load();
  const user = db.users.find(u => u.id === userId);
  if (!user) return [];
  // Owned servers + subuser servers
  const ownedIds = user.servers || [];
  const subuserIds = db.servers
    .filter(s => s.subusers && s.subusers.some(su => su.userId === userId))
    .map(s => s.id);
  const allIds = [...new Set([...ownedIds, ...subuserIds])];
  return db.servers.filter(s => allIds.includes(s.id));
}

function createServer(ownerId, name) {
  const db = load();
  const server = {
    id: genId(),
    ownerId,
    name,
    vps: {
      host: '',
      port: 22,
      username: '',
      password: '',
      serverPath: '/home/minecraft/server',
      startCommand: 'java -Xmx4G -jar server.jar nogui',
      rconPassword: '',
      rconPort: 25575
    },
    subusers: [],
    createdAt: new Date().toISOString()
  };
  db.servers.push(server);
  // Link to owner
  const ownerIdx = db.users.findIndex(u => u.id === ownerId);
  if (ownerIdx !== -1) {
    db.users[ownerIdx].servers = db.users[ownerIdx].servers || [];
    db.users[ownerIdx].servers.push(server.id);
  }
  save(db);
  return server;
}

function updateServer(id, updates) {
  const db = load();
  const idx = db.servers.findIndex(s => s.id === id);
  if (idx === -1) return null;
  db.servers[idx] = { ...db.servers[idx], ...updates };
  save(db);
  return db.servers[idx];
}

// ─── SUBUSERS ─────────────────────────────────────────────────────────────────
function addSubuser(serverId, userId, permissions) {
  const db = load();
  const idx = db.servers.findIndex(s => s.id === serverId);
  if (idx === -1) return null;
  // Remove if already exists
  db.servers[idx].subusers = db.servers[idx].subusers.filter(su => su.userId !== userId);
  db.servers[idx].subusers.push({ userId, permissions });
  save(db);
  return db.servers[idx];
}

function removeSubuser(serverId, userId) {
  const db = load();
  const idx = db.servers.findIndex(s => s.id === serverId);
  if (idx === -1) return null;
  db.servers[idx].subusers = db.servers[idx].subusers.filter(su => su.userId !== userId);
  save(db);
  return db.servers[idx];
}

function getPermissions(server, userId) {
  if (!server) return {};
  if (server.ownerId === userId) {
    // Owner has all permissions
    return { console: true, start_stop: true, files: true, settings: true, security: true, installer: true, subusers: true };
  }
  const su = server.subusers && server.subusers.find(s => s.userId === userId);
  return su ? su.permissions : {};
}

module.exports = {
  getUsers, getUserById, getUserByUsername, createUser, updateUser,
  getServerById, getServersForUser, createServer, updateServer,
  addSubuser, removeSubuser, getPermissions
};
