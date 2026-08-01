const express = require('express');
const session = require('express-session');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const db = require('./database');
const ssh = require('./ssh');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
    secret: 'anarchium-super-secret-key', // In prod, use .env
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000 } // 24 hours
}));

// Serve static files
app.use(express.static(path.join(__dirname, '../public')));

// Routes
const authRoutes = require('./routes/auth');
const apiRoutes = require('./routes/api');

app.post('/api/register', authRoutes.register);
app.post('/api/login', authRoutes.login);
app.post('/api/logout', authRoutes.logout);
app.get('/api/me', authRoutes.getMe);

app.use('/api', authRoutes.requireAuth, apiRoutes);

// Socket.io for console
io.use((socket, next) => {
    session({
        secret: 'anarchium-super-secret-key',
        resave: false,
        saveUninitialized: false
    })(socket.request, socket.request.res || {}, next);
});

io.on('connection', (socket) => {
    const session = socket.request.session;
    if (!session || !session.userId) {
        socket.disconnect();
        return;
    }

    socket.on('join_server', async (serverId) => {
        const serverInfo = db.getServerById(serverId);
        if (!serverInfo) {
            socket.emit('console_data', '\r\n\x1b[31m[ERROR] Server not found.\x1b[0m\r\n');
            return;
        }
        
        const perms = db.getPermissions(serverInfo, session.userId);
        if (!perms.console) {
            socket.emit('console_data', '\r\n\x1b[31m[ERROR] Permission denied to view console.\x1b[0m\r\n');
            return;
        }

        socket.emit('console_data', `\r\n\x1b[32mAnarchium Panel Console Initialized for [${serverInfo.name}].\x1b[0m\r\n`);
        socket.emit('console_data', `\x1b[36mConnecting to VPS at ${serverInfo.vps.host}...\x1b[0m\r\n`);
        
        await ssh.startConsoleStream(serverId, socket, io);
    });
});

const PORT = 3000;
server.listen(PORT, () => {
    console.log(`Anarchium Panel running on http://localhost:${PORT}`);
});
