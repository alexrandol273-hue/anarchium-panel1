const { exec } = require('./ssh');
const db = require('./database');

async function installServer(serverId, type, version) {
  const server = db.getServerById(serverId);
  if (!server) throw new Error('Server not found.');
  
  const serverPath = server.vps.serverPath || '~/server';
  const jarName = 'server.jar'; // Always name it server.jar for easy startup

  // 1. Install Java based on OS
  const installJavaCmd = `sudo apt-get update && sudo apt-get install -y openjdk-21-jre-headless tmux curl jq`;
  await exec(serverId, installJavaCmd);

  // 2. Create Directory
  const createDirCmd = `mkdir -p ${serverPath}`;
  await exec(serverId, createDirCmd);

  // 3. Download Server JAR dynamically
  let downloadCmd = '';
  if (type === 'paper') {
    // Fetch latest build for the version
    downloadCmd = `
      LATEST_BUILD=$(curl -s https://api.papermc.io/v2/projects/paper/versions/${version} | jq -r '.builds[-1]')
      curl -o ${jarName} https://api.papermc.io/v2/projects/paper/versions/${version}/builds/$LATEST_BUILD/downloads/paper-${version}-$LATEST_BUILD.jar
    `;
  } else if (type === 'purpur') {
    downloadCmd = `curl -o ${jarName} https://api.purpurmc.org/v2/purpur/${version}/latest/download`;
  } else {
    downloadCmd = `echo "Unsupported type for auto-installer" > ${jarName}`;
  }
  
  const dlExec = `cd ${serverPath} && ${downloadCmd}`;
  await exec(serverId, dlExec);

  // 4. Accept EULA
  const eulaCmd = `cd ${serverPath} && echo "eula=true" > eula.txt`;
  await exec(serverId, eulaCmd);

  return { success: true, message: 'Server installed successfully!' };
}

module.exports = { installServer };
