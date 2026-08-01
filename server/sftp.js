const SftpClient = require('ssh2-sftp-client');
const db = require('./database');

async function getSftp(serverId) {
  const server = db.getServerById(serverId);
  if (!server || !server.vps.host) throw new Error('VPS not configured.');
  const sftp = new SftpClient();
  await sftp.connect({
    host: server.vps.host,
    port: server.vps.port || 22,
    username: server.vps.username,
    password: server.vps.password,
    readyTimeout: 10000
  });
  return sftp;
}

async function listDir(serverId, remotePath) {
  const sftp = await getSftp(serverId);
  try {
    const list = await sftp.list(remotePath);
    return list.map(item => ({
      name: item.name,
      type: item.type === 'd' ? 'directory' : 'file',
      size: item.size,
      modifyTime: item.modifyTime
    }));
  } finally { sftp.end(); }
}

async function readFile(serverId, remotePath) {
  const sftp = await getSftp(serverId);
  try {
    const buf = await sftp.get(remotePath);
    return buf.toString('utf8');
  } finally { sftp.end(); }
}

async function writeFile(serverId, remotePath, content) {
  const sftp = await getSftp(serverId);
  try {
    const buf = Buffer.from(content, 'utf8');
    await sftp.put(buf, remotePath);
  } finally { sftp.end(); }
}

async function deleteItem(serverId, remotePath, isDir) {
  const sftp = await getSftp(serverId);
  try {
    if (isDir) await sftp.rmdir(remotePath, true);
    else await sftp.delete(remotePath);
  } finally { sftp.end(); }
}

async function renameItem(serverId, oldPath, newPath) {
  const sftp = await getSftp(serverId);
  try { await sftp.rename(oldPath, newPath); }
  finally { sftp.end(); }
}

async function mkdir(serverId, remotePath) {
  const sftp = await getSftp(serverId);
  try { await sftp.mkdir(remotePath, true); }
  finally { sftp.end(); }
}

async function upload(serverId, localPath, remotePath) {
  const sftp = await getSftp(serverId);
  try { await sftp.put(localPath, remotePath); }
  finally { sftp.end(); }
}

async function download(serverId, remotePath) {
  const sftp = await getSftp(serverId);
  try {
    const buf = await sftp.get(remotePath);
    return buf;
  } finally { sftp.end(); }
}

module.exports = { listDir, readFile, writeFile, deleteItem, renameItem, mkdir, upload, download };
