const bcrypt = require('bcrypt');
const db = require('../database');

async function register(req, res) {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ success: false, message: 'Username and password required.' });
  if (username.length < 3) return res.status(400).json({ success: false, message: 'Username must be at least 3 characters.' });
  if (password.length < 6) return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
  if (db.getUserByUsername(username)) return res.status(409).json({ success: false, message: 'Username already taken.' });

  const passwordHash = await bcrypt.hash(password, 10);
  const user = db.createUser(username, passwordHash);

  // Create a default server entry for them
  db.createServer(user.id, `${username}'s Server`);

  req.session.userId = user.id;
  req.session.username = user.username;
  res.json({ success: true });
}

async function login(req, res) {
  const { username, password } = req.body;
  const user = db.getUserByUsername(username);
  if (!user) return res.status(401).json({ success: false, message: 'Invalid username or password.' });

  const match = await bcrypt.compare(password, user.passwordHash);
  if (!match) return res.status(401).json({ success: false, message: 'Invalid username or password.' });

  req.session.userId = user.id;
  req.session.username = user.username;
  res.json({ success: true });
}

function logout(req, res) {
  req.session.destroy();
  res.json({ success: true });
}

function getMe(req, res) {
  if (!req.session.userId) return res.status(401).json({ success: false });
  const user = db.getUserById(req.session.userId);
  if (!user) return res.status(401).json({ success: false });
  // Never send password hash
  const { passwordHash, ...safeUser } = user;
  const servers = db.getServersForUser(user.id);
  res.json({ success: true, user: safeUser, servers });
}

function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ success: false, message: 'Not authenticated.' });
  next();
}

module.exports = { register, login, logout, getMe, requireAuth };
