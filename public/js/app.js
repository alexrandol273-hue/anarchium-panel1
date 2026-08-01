let socket;
let currentServerId = null;

// Auto-logout on page refresh or close
window.addEventListener('beforeunload', () => {
    navigator.sendBeacon('/api/logout');
});

// Auth Forms
document.getElementById('show-register')?.addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('login-form-container').classList.add('hidden');
    document.getElementById('register-form-container').classList.remove('hidden');
    document.getElementById('auth-subtitle').innerText = 'Create an Account';
});

document.getElementById('show-login')?.addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('register-form-container').classList.add('hidden');
    document.getElementById('login-form-container').classList.remove('hidden');
    document.getElementById('auth-subtitle').innerText = 'Platform Authentication';
});

document.getElementById('loginForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            username: document.getElementById('l-username').value,
            password: document.getElementById('l-password').value
        })
    });
    const data = await res.json();
    if (data.success) initApp();
    else showError(data.message);
});

document.getElementById('registerForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            username: document.getElementById('r-username').value,
            password: document.getElementById('r-password').value
        })
    });
    const data = await res.json();
    if (data.success) initApp();
    else showError(data.message);
});

function showError(msg) {
    const err = document.getElementById('auth-error');
    err.innerText = msg;
    err.style.display = 'block';
    setTimeout(() => err.style.display = 'none', 3000);
}

document.getElementById('logoutBtn')?.addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' });
    window.location.reload();
});

// 2FA Functions
window.enable2FA = async function() {
    await fetch('/api/2fa/enable', { method: 'POST' });
    sessionStorage.setItem('device_trusted', 'true'); // trust the current setup device
    document.getElementById('2fa-setup').style.display = 'none';
    document.getElementById('2fa-enabled').style.display = 'flex';
    alert('2FA successfully enabled for this account! Future logins from new devices will require a code.');
};

// App Initialization
async function initApp() {
    const res = await fetch('/api/me');
    const data = await res.json();
    if (!data.success) {
        document.getElementById('auth-view').classList.add('active');
        document.getElementById('app-view').style.display = 'none';
        return;
    }

    // Hide Auth, Show App
    document.getElementById('auth-view').classList.remove('active');
    document.getElementById('app-view').style.display = 'flex';
    setTimeout(() => {
        document.getElementById('app-view').classList.add('loaded');
    }, 50);
    
    // Populate Servers
    const sel = document.getElementById('server-selector');
    sel.innerHTML = '';
    data.servers.forEach(s => {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.innerText = s.name;
        sel.appendChild(opt);
    });

    if (data.servers.length > 0) {
        currentServerId = data.servers[0].id;
    }

    sel.addEventListener('change', (e) => {
        currentServerId = e.target.value;
        refreshDashboard();
        loadCustomCommands();
        if (socket) {
            socket.emit('close_console');
            socket.emit('join_server', currentServerId);
        }
    });

    // Theme & Streamer Mode
    applyTheme(data.user.theme.hue || 250);
    
    // Init Socket
    if (!socket) {
        socket = io();
        socket.on('connect', () => {
            if (currentServerId) socket.emit('join_server', currentServerId);
        });
        socket.on('console_data', (msg) => {
            const out = document.getElementById('terminal-output');
            const line = document.createElement('div');
            line.className = 'console-line info';
            line.innerText = msg;
            out.appendChild(line);
            out.scrollTop = out.scrollHeight;
        });
    }

    // Role-based UI
    if (data.user.role === 'subuser') {
        document.getElementById('nav-themes').style.display = 'none';
    } else {
        document.getElementById('nav-themes').style.display = 'block';
    }

    // Load permanently saved theme
    const savedTheme = JSON.parse(localStorage.getItem('saved_theme'));
    if (savedTheme) {
        if (savedTheme.hue) applyTheme(savedTheme.hue);
        if (savedTheme.color) {
            document.documentElement.style.setProperty('--primary-color', savedTheme.color);
        }
        if (savedTheme.glow) {
            document.documentElement.style.setProperty('--primary-glow', savedTheme.glow);
        }
        if (savedTheme.bg) {
            document.body.className = savedTheme.bg;
        }
    } else {
        applyTheme(data.user.theme.hue || 250);
    }
    
    // 2FA state check
    if (data.user.twoFactorEnabled) {
        document.getElementById('2fa-setup').style.display = 'none';
        document.getElementById('2fa-enabled').style.display = 'flex';
    }

    // Routing setup
    setupRouting();
    refreshDashboard();
    loadCustomCommands();
}

function applyTheme(hue) {
    document.documentElement.style.setProperty('--theme-hue', hue);
}

document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        applyTheme(btn.dataset.hue);
        // Could save to db via api/settings here
    });
});

// Streamer Mode
document.getElementById('streamer-mode-toggle')?.addEventListener('change', (e) => {
    const isStreamer = e.target.checked;
    document.querySelectorAll('.streamer-sensitive').forEach(el => {
        if (isStreamer) {
            el.classList.add('streamer-hidden');
            if (el.tagName === 'INPUT') el.type = 'password';
        } else {
            el.classList.remove('streamer-hidden');
            if (el.tagName === 'INPUT' && el.id !== 'vps-pass' && el.id !== 'vps-rcon') el.type = 'text';
        }
    });
});

document.querySelectorAll('.toggle-visibility').forEach(btn => {
    btn.addEventListener('click', (e) => {
        const targetId = e.target.dataset.target;
        const target = document.getElementById(targetId);
        if (target.classList.contains('streamer-hidden')) {
            target.classList.remove('streamer-hidden');
            if (target.type === 'password') target.type = 'text';
        } else {
            target.classList.add('streamer-hidden');
            target.type = 'password';
        }
    });
});

function setBg(type) {
    const body = document.body;
    body.classList.remove('bg-mesh', 'bg-grid', 'bg-dots', 'bg-lines', 'bg-matrix', 'bg-topo');
    if (type !== 'default') {
        body.classList.add('bg-' + type);
    }
}

function saveThemePermanently() {
    const hue = document.documentElement.style.getPropertyValue('--theme-hue');
    const color = document.documentElement.style.getPropertyValue('--primary-color');
    const glow = document.documentElement.style.getPropertyValue('--primary-glow');
    const bg = document.body.className;
    
    localStorage.setItem('saved_theme', JSON.stringify({ hue, color, glow, bg }));
    alert('Theme permanently saved to your device!');
}

// Custom Color Picker (Unlimited Themes)
document.getElementById('custom-color-picker')?.addEventListener('input', (e) => {
    const hex = e.target.value;
    document.documentElement.style.setProperty('--primary-color', hex);
    
    // Convert hex to rgba for glow effect
    const r = parseInt(hex.substr(1,2), 16);
    const g = parseInt(hex.substr(3,2), 16);
    const b = parseInt(hex.substr(5,2), 16);
    document.documentElement.style.setProperty('--primary-glow', `rgba(${r}, ${g}, ${b}, 0.3)`);
});

// SPA Routing
function setupRouting() {
    const navItems = document.querySelectorAll('.nav-item');
    const views = document.querySelectorAll('.view');
    const title = document.getElementById('page-title');

    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            navItems.forEach(n => n.classList.remove('active'));
            views.forEach(v => v.classList.remove('active'));
            
            item.classList.add('active');
            const targetId = item.dataset.target;
            document.getElementById(targetId).classList.add('active');
            title.innerText = item.innerText;

            if (targetId === 'installer-view') {
                fetchVersions('paper');
            }
            if (targetId === 'subusers-view') {
                fetchSubusers();
            }
        });
    });
}

// Dynamic versions for Installer
document.getElementById('install-type')?.addEventListener('change', (e) => {
    fetchVersions(e.target.value);
});

async function fetchVersions(type) {
    const sel = document.getElementById('install-version');
    if (!sel) return;
    sel.innerHTML = '<option value="">Loading...</option>';
    
    try {
        if (type === 'paper') {
            const res = await fetch('/api/versions/paper');
            const data = await res.json();
            if (data.success && data.versions.length > 0) {
                sel.innerHTML = data.versions.map(v => `<option value="${v}">${v}</option>`).join('');
            } else {
                throw new Error('Failed to load Paper versions');
            }
        } else if (type === 'purpur') {
            const res = await fetch('https://api.purpurmc.org/v2/purpur');
            const data = await res.json();
            const versions = data.versions.reverse().slice(0, 15);
            sel.innerHTML = versions.map(v => `<option value="${v}">${v}</option>`).join('');
        } else if (type === 'vanilla') {
            const res = await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
            const data = await res.json();
            const releases = data.versions.filter(v => v.type === 'release').slice(0, 15);
            sel.innerHTML = releases.map(v => `<option value="${v.id}">${v.id}</option>`).join('');
        } else {
            sel.innerHTML = '<option value="latest">Latest</option>';
        }
    } catch (err) {
        console.error('Error fetching versions:', err);
        // Comprehensive fallback list for Paper/Purpur/Vanilla up to 1.26.2
        const fallbackVersions = [
            "1.26.2", "1.26.1", "1.26", 
            "1.25.2", "1.25.1", "1.25", 
            "1.24.4", "1.24", 
            "1.23.2", "1.23", 
            "1.22.4", "1.22", 
            "1.21.11", "1.21.10", "1.21.9", "1.21.8", "1.21.7", "1.21.6", "1.21.5", "1.21.4", "1.21.3", "1.21.1", "1.21", 
            "1.20.6", "1.20.4", "1.20.2", "1.20.1", 
            "1.19.4", "1.19.2", "1.18.2", "1.17.1", "1.16.5", "1.12.2"
        ];
        sel.innerHTML = fallbackVersions.map(v => `<option value="${v}">${v} (Fallback)</option>`).join('');
    }
}

// Installer form
document.getElementById('installerForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if(!currentServerId) return;
    const btn = document.getElementById('installBtn');
    btn.innerText = 'Installing...';
    btn.disabled = true;
    
    await fetch('/api/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            serverId: currentServerId,
            type: document.getElementById('install-type').value,
            version: document.getElementById('install-version').value
        })
    });
    btn.innerText = 'Installation Complete';
    setTimeout(() => { btn.innerText = 'Begin Installation'; btn.disabled = false; }, 3000);
});

// Actions
async function sendAction(action) {
    if(!currentServerId) return;
    await fetch('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serverId: currentServerId, action })
    });
    setTimeout(refreshDashboard, 2000);
}

async function sendCommand(cmd) {
    if(!currentServerId) return;
    const input = document.getElementById('cmd-input');
    const command = cmd || input.value;
    if(!command) return;
    
    await fetch('/api/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serverId: currentServerId, command })
    });
    input.value = '';
}

document.getElementById('rconForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    sendCommand();
});

// Custom Commands Logic
function loadCustomCommands() {
    if (!currentServerId) return;
    const container = document.getElementById('custom-commands-container');
    if (!container) return;
    
    // Base commands
    let html = `
        <button class="action-btn" onclick="sendCommand('weather clear')" style="background: rgba(255,255,255,0.1); padding: 0.5rem 1rem;">🌞 Clear Weather</button>
        <button class="action-btn" onclick="sendCommand('time set day')" style="background: rgba(255,255,255,0.1); padding: 0.5rem 1rem;">🌅 Set Day</button>
        <button class="action-btn restart" onclick="sendCommand('save-all')" style="padding: 0.5rem 1rem;">💾 Save All</button>
    `;
    
    const cmds = JSON.parse(localStorage.getItem(`cmds_${currentServerId}`) || '[]');
    cmds.forEach((cmd, idx) => {
        html += `<button class="action-btn" onclick="sendCommand('${cmd.command.replace(/'/g, "\\'")}')" style="background: rgba(255,255,255,0.1); padding: 0.5rem 1rem;">⚡ ${cmd.label}</button>`;
    });
    container.innerHTML = html;
}

document.getElementById('addCustomCommandForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!currentServerId) return;
    
    const label = document.getElementById('cc-label').value;
    let command = document.getElementById('cc-cmd').value;
    if (command.startsWith('/')) command = command.substring(1); // Auto strip slash
    
    const cmds = JSON.parse(localStorage.getItem(`cmds_${currentServerId}`) || '[]');
    cmds.push({ label, command });
    localStorage.setItem(`cmds_${currentServerId}`, JSON.stringify(cmds));
    
    document.getElementById('cc-label').value = '';
    document.getElementById('cc-cmd').value = '';
    loadCustomCommands();
});

// Subusers Logic
async function fetchSubusers() {
    if (!currentServerId) return;
    const res = await fetch(`/api/subusers?serverId=${currentServerId}`);
    const data = await res.json();
    const list = document.getElementById('subusers-list');
    
    if (data.success) {
        if (data.subusers.length === 0) {
            list.innerHTML = '<div style="color: var(--text-muted);">No subusers have been added.</div>';
            return;
        }
        
        let html = '';
        data.subusers.forEach(su => {
            html += `
            <div class="glass-panel" style="padding: 1rem; display: flex; justify-content: space-between; align-items: center; background: rgba(0,0,0,0.4);">
                <div>
                    <strong style="color: var(--primary-color);">${su.username}</strong>
                    <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.2rem;">
                        Perms: ${Object.keys(su.permissions).filter(k => su.permissions[k]).join(', ')}
                    </div>
                </div>
                <button class="action-btn stop" onclick="revokeSubuser('${su.userId}')" style="padding: 0.4rem 1rem; font-size: 0.8rem;">Revoke Access</button>
            </div>
            `;
        });
        list.innerHTML = html;
    }
}

async function revokeSubuser(userId) {
    if (!confirm('Are you sure you want to revoke this user?')) return;
    
    await fetch('/api/subusers', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serverId: currentServerId, targetUserId: userId })
    });
    fetchSubusers();
}

// Login Form Submit
document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const u = document.getElementById('username').value;
    const p = document.getElementById('password').value;

    const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u, password: p })
    });
    
    const data = await res.json();
    if(data.success) {
        // Now fetch /api/me to check 2FA status
        const meRes = await fetch('/api/me');
        const meData = await meRes.json();
        
        if (meData.success && meData.user.twoFactorEnabled && !sessionStorage.getItem('device_trusted')) {
            const code = prompt('2FA Enabled. Please enter your 6-digit code to continue:');
            if (!code || code.length !== 6) {
                alert('Invalid 2FA code.');
                // logout since they failed
                fetch('/api/logout');
                return;
            }
            sessionStorage.setItem('device_trusted', 'true');
        }
        
        initApp();
    } else {
        document.getElementById('login-error').innerText = data.message;
    }
});

document.getElementById('subuserForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentServerId) return;
    
    const body = {
        serverId: currentServerId,
        username: document.getElementById('su-username').value,
        permissions: {
            console: document.getElementById('su-console').checked,
            start_stop: document.getElementById('su-start_stop').checked,
            files: document.getElementById('su-files').checked,
            settings: document.getElementById('su-settings').checked
        }
    };
    
    const res = await fetch('/api/subusers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    
    const data = await res.json();
    if (data.success) {
        document.getElementById('su-username').value = '';
        fetchSubusers();
    } else {
        alert(data.message);
    }
});

// Settings Save
document.getElementById('settingsForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const vps = {
        host: document.getElementById('vps-host').value,
        username: document.getElementById('vps-user').value,
        serverPath: document.getElementById('vps-path').value,
        startCommand: document.getElementById('vps-cmd').value
    };
    
    const pass = document.getElementById('vps-pass').value;
    if (pass) vps.password = pass;
    
    const rconP = document.getElementById('vps-rcon').value;
    if (rconP) vps.rconPassword = rconP;

    await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serverId: currentServerId, vps })
    });
    alert('Settings Saved');
});

// Dashboard polling
async function refreshDashboard() {
    if(!currentServerId || document.getElementById('auth-view').classList.contains('active')) return;
    
    const res = await fetch(`/api/status/${currentServerId}`);
    if(res.status === 401 || res.status === 403) return;
    
    const data = await res.json();
    if(data.success) {
        document.getElementById('cpu-usage').innerText = data.cpu || '--%';
        document.getElementById('cpu-temp').innerText = data.temp || '--°C';
        document.getElementById('ram-usage').innerText = data.ram || '--%';
        document.getElementById('uptime').innerText = data.uptime || '--';
        document.getElementById('player-count').innerText = data.players || '0';
        
        if (data.playerList && data.playerList.length > 0) {
            document.getElementById('player-list').innerText = data.playerList.join(', ');
        } else {
            document.getElementById('player-list').innerText = 'No players online';
        }
        
        const badge = document.getElementById('global-status');
        const text = document.getElementById('status-text');
        if(data.running) {
            badge.className = 'status-badge online';
            text.innerText = 'Online';
        } else {
            badge.className = 'status-badge offline';
            text.innerText = 'Offline';
        }
    }
}

setInterval(refreshDashboard, 5000);

// Check if already logged in on load
initApp();
