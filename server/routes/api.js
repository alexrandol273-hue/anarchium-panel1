const express = require('express');
const router = express.Router();
const db = require('../database');
const ssh = require('../ssh');
const sftp = require('../sftp');
const rcon = require('../rcon');
const installer = require('../installer');
const multer = require('multer');
const upload = multer({ dest: 'uploads/' });
const fs = require('fs');

// Middleware to check if user has access to this server
async function requireServerAccess(req, res, next) {
  const serverId = req.params?.serverId || req.body?.serverId || req.query?.serverId;
  if (!serverId) return res.status(400).json({ success: false, message: 'Server ID required.' });
  
  const server = db.getServerById(serverId);
  if (!server) return res.status(404).json({ success: false, message: 'Server not found.' });

  const perms = db.getPermissions(server, req.session.userId);
  if (Object.keys(perms).length === 0) {
    return res.status(403).json({ success: false, message: 'Forbidden.' });
  }
  
  req.server = server;
  req.perms = perms;
  next();
}

// ─── STATUS & CONTROLS ────────────────────────────────────────────────────────
router.get('/status/:serverId', requireServerAccess, async (req, res) => {
  const status = await ssh.getStatus(req.server.id);
  
  if (status.running) {
    try {
      const rconRes = await rcon.sendCommand(req.server.id, 'list');
      // format: "There are X of a max of Y players online: Notch, Steve"
      const match = rconRes.match(/online: (.*)/);
      status.playerList = match && match[1].trim() !== '' ? match[1].split(', ') : [];
    } catch(err) {
      status.playerList = [];
    }
  } else {
    status.playerList = [];
  }
  
  res.json({ success: true, ...status });
});

router.post('/action', requireServerAccess, async (req, res) => {
  if (!req.perms.start_stop) return res.status(403).json({ success: false, message: 'Permission denied.' });
  try {
    await ssh.serverAction(req.server.id, req.body.action);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── COMMANDS ─────────────────────────────────────────────────────────────────
router.post('/command', requireServerAccess, async (req, res) => {
  if (!req.perms.console) return res.status(403).json({ success: false, message: 'Permission denied.' });
  try {
    const response = await rcon.sendCommand(req.server.id, req.body.command);
    res.json({ success: true, response });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── FILE MANAGER ─────────────────────────────────────────────────────────────
router.get('/files', requireServerAccess, async (req, res) => {
  if (!req.perms.files) return res.status(403).json({ success: false, message: 'Permission denied.' });
  try {
    const path = req.query.path || req.server.vps.serverPath || '/';
    const files = await sftp.listDir(req.server.id, path);
    res.json({ success: true, files });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/files/read', requireServerAccess, async (req, res) => {
  if (!req.perms.files) return res.status(403).json({ success: false, message: 'Permission denied.' });
  try {
    const content = await sftp.readFile(req.server.id, req.query.path);
    res.json({ success: true, content });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/files/write', requireServerAccess, async (req, res) => {
  if (!req.perms.files) return res.status(403).json({ success: false, message: 'Permission denied.' });
  try {
    await sftp.writeFile(req.server.id, req.body.path, req.body.content);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.delete('/files', requireServerAccess, async (req, res) => {
  if (!req.perms.files) return res.status(403).json({ success: false, message: 'Permission denied.' });
  try {
    await sftp.deleteItem(req.server.id, req.body.path, req.body.isDir);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/files/upload', requireServerAccess, upload.single('file'), async (req, res) => {
  if (!req.perms.files) return res.status(403).json({ success: false, message: 'Permission denied.' });
  try {
    const targetPath = req.body.path + '/' + req.file.originalname;
    await sftp.upload(req.server.id, req.file.path, targetPath);
    fs.unlinkSync(req.file.path);
    res.json({ success: true });
  } catch (err) {
    if (req.file) fs.unlinkSync(req.file.path);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── INSTALLER ────────────────────────────────────────────────────────────────
router.post('/install', requireServerAccess, async (req, res) => {
  if (!req.perms.installer) return res.status(403).json({ success: false, message: 'Permission denied.' });
  try {
    const result = await installer.installServer(req.server.id, req.body.type, req.body.version);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── SETTINGS ─────────────────────────────────────────────────────────────────
router.post('/settings', requireServerAccess, async (req, res) => {
  if (!req.perms.settings) return res.status(403).json({ success: false, message: 'Permission denied.' });
  const { vps } = req.body;
  if (vps) {
    db.updateServer(req.server.id, { vps: { ...req.server.vps, ...vps } });
  }
  res.json({ success: true });
});

// ─── SUBUSERS ─────────────────────────────────────────────────────────────────
router.get('/subusers', requireServerAccess, async (req, res) => {
  if (!req.perms.subusers) return res.status(403).json({ success: false, message: 'Permission denied.' });
  const server = db.getServerById(req.server.id);
  const subusers = [];
  for (const su of server.subusers || []) {
    const user = db.getUserById(su.userId);
    if (user) {
      subusers.push({ userId: user.id, username: user.username, permissions: su.permissions });
    }
  }
  res.json({ success: true, subusers });
});

router.post('/subusers', requireServerAccess, async (req, res) => {
  if (!req.perms.subusers) return res.status(403).json({ success: false, message: 'Permission denied.' });
  const { username, permissions } = req.body;
  const targetUser = db.getUserByUsername(username);
  if (!targetUser) return res.status(404).json({ success: false, message: 'User not found.' });
  if (targetUser.id === req.server.ownerId) return res.status(400).json({ success: false, message: 'Cannot add the owner as a subuser.' });
  
  db.addSubuser(req.server.id, targetUser.id, permissions);
  res.json({ success: true });
});

router.delete('/subusers', requireServerAccess, async (req, res) => {
  if (!req.perms.subusers) return res.status(403).json({ success: false, message: 'Permission denied.' });
  const { targetUserId } = req.body;
  const server = db.getServerById(req.server.id);
  
  if (server.subusers) {
    server.subusers = server.subusers.filter(su => su.userId !== targetUserId);
    db.updateServer(req.server.id, { subusers: server.subusers });
  }
  res.json({ success: true });
});

// ─── SECURITY ──────────────────────────────────────────────────────────────────
router.post('/2fa/enable', async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ success: false, message: 'Not logged in.' });
  const user = db.getUserById(req.session.userId);
  if (user) {
    user.twoFactorEnabled = true;
    db.saveDB();
    res.json({ success: true });
  } else {
    res.status(404).json({ success: false });
  }
});

// ─── INSTALLER VERSIONS ───────────────────────────────────────────────────────
router.get('/versions/paper', async (req, res) => {
  try {
    const response = await fetch('https://api.papermc.io/v2/projects/paper', {
      headers: { 'User-Agent': 'AnarchiumPanel/1.0' }
    });
    if (!response.ok) throw new Error('API Error: ' + response.statusText);
    const data = await response.json();
    const versions = data.versions ? data.versions.slice(-15).reverse() : [];
    res.json({ success: true, versions });
  } catch (err) {
    res.json({ success: false, message: err.message, versions: [] });
  }
});

module.exports = router;
