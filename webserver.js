const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

class WebServer {
    constructor() {
        this.app = express();
        this.server = http.createServer(this.app);
        this.io = socketIo(this.server);
        this.port = 3001;

        this.setupRoutes();
        this.setupSocketIO();
    }

    setupRoutes() {
        // Middleware for JSON parsing
        this.app.use(express.json());

        // The new control API is separate from the legacy dashboard while it is tested.
        const { PcMonitor } = require('./lib/pc-monitor');
        const { execFile } = require('child_process');
        const monitor = () => {
            if (!this.pcMonitor) {
                const config = require('./config.json');
                const port = Number(config.remoteAccessPort);
                this.pcMonitor = new PcMonitor({
                    host: config.serverip,
                    remotePort: Number.isInteger(port) && port > 0 && port <= 65535 ? port : null,
                    logPath: path.join(__dirname, 'pc-activity.jsonl'),
                    runSignal: () => new Promise((resolve, reject) => execFile('bash', [path.join(__dirname, 'shellscripts', 'post.sh')], { timeout: 30000 }, error => error ? reject(error) : resolve())),
                    runShutdownSignal: () => new Promise((resolve, reject) => execFile('bash', [path.join(__dirname, 'shellscripts', 'shutdown.sh')], { timeout: 30000 }, error => error ? reject(error) : resolve()))
                });
            }
            return this.pcMonitor;
        };
        this.getPcMonitor = monitor;
        this.app.get('/api/control/status', async (req, res) => {
            try { res.json(await monitor().check()); } catch (error) { res.status(503).json({ pc: 'unknown', remote: 'unknown', error: 'Statusprüfung nicht verfügbar' }); }
        });
        this.app.get('/api/control/activity', (req, res) => {
            try { res.json({ events: monitor().events.slice().reverse() }); } catch (error) { res.status(503).json({ error: 'Verlauf nicht verfügbar' }); }
        });
        this.app.post('/api/control/start', async (req, res) => {
            try {
                const pc = monitor();
                await pc.start();
                res.status(202).json(pc.state);
                const deadline = Date.now() + 90000;
                const poll = async () => {
                    try {
                        if ((await pc.check()).pc === 'online') return pc.finishStart(true);
                        if (Date.now() >= deadline) return pc.finishStart(false);
                        setTimeout(poll, 5000);
                    } catch (error) { pc.finishStart(false); }
                };
                setTimeout(poll, 5000);
            } catch (error) {
                res.status(['already_online', 'status_unknown', 'operation_in_progress'].includes(error.message) ? 409 : 500).json({ error: error.message });
            }
        });
        this.app.post('/api/control/shutdown', async (req, res) => {
            try {
                const pc = monitor();
                await pc.shutdown();
                res.status(202).json(pc.state);
                const deadline = Date.now() + 90000;
                const poll = async () => {
                    try {
                        if ((await pc.check()).pc === 'offline') return pc.finishShutdown(true);
                        if (Date.now() >= deadline) return pc.finishShutdown(false);
                        setTimeout(poll, 5000);
                    } catch (error) { pc.finishShutdown(false); }
                };
                setTimeout(poll, 5000);
            } catch (error) {
                res.status(['already_offline', 'status_unknown', 'operation_in_progress'].includes(error.message) ? 409 : 500).json({ error: error.message });
            }
        });

        // Serve static files
        this.app.use(express.static(path.join(__dirname, 'public')));

        // Main dashboard route
        this.app.get('/', (req, res) => {
            res.sendFile(path.join(__dirname, 'public', 'control.html'));
        });

        this.app.get('/dashboard', (req, res) => {
            res.sendFile(path.join(__dirname, 'public', 'control.html'));
        });

        this.app.get('/legacy', (req, res) => res.sendFile(path.join(__dirname, 'public', 'dashboard.html')));

        // Convenience redirect to Tailscale admin page
        this.app.get('/tailscale', (req, res) => {
            res.redirect('https://login.tailscale.com/admin/machines');
        });

        // PC status endpoint
        this.app.get('/api/pc/status', (req, res) => {
            const { exec } = require('child_process');
            const config = require('./config.json');

            exec(`ping -c 1 ${config.serverip}`, (err) => {
                res.json({
                    pcStatus: err ? 'OFFLINE' : 'ONLINE',
                    pcIP: config.serverip,
                    timestamp: new Date().toISOString(),
                    botStatus: 'ONLINE' // Bot is online if this responds
                });
            });
        });

        // PC control endpoints
        // GET endpoint for direct PC start via URL - shows HTML page
        this.app.get('/start-pc', (req, res) => {
            res.sendFile(path.join(__dirname, 'public', 'pc-start.html'));
        });

        // API endpoint for direct PC start via URL
        this.app.get('/api/pc/start', (req, res) => {
            const { exec } = require('child_process');
            const scriptPath = path.join(__dirname, 'shellscripts', 'post.sh');

            console.log('PC start command initiated via GET request');

            // Execute the start script with 30-second timeout
            const child = exec(`bash "${scriptPath}"`, { timeout: 30000 }, (error, stdout, stderr) => {
                if (error) {
                    console.error('PC start script error:', error);

                    // Handle timeout specifically
                    if (error.killed && error.signal === 'SIGTERM') {
                        return res.status(408).json({
                            success: false,
                            message: 'PC start command timed out after 30 seconds',
                            timestamp: new Date().toISOString(),
                            status: 'timeout'
                        });
                    }

                    return res.status(500).json({
                        success: false,
                        message: 'Failed to execute PC start command',
                        error: error.message,
                        timestamp: new Date().toISOString(),
                        status: 'error'
                    });
                }

                console.log('PC start script completed successfully');
                if (stdout) console.log('Start script stdout:', stdout);
                if (stderr) console.log('Start script stderr:', stderr);

                res.json({
                    success: true,
                    message: 'PC start command executed successfully',
                    timestamp: new Date().toISOString(),
                    status: 'starting'
                });

                // Broadcast immediate status update after start command
                setTimeout(() => {
                    this.broadcastPCStatus();
                }, 2000);
            });

            // Handle process errors
            child.on('error', (error) => {
                console.error('PC start process error:', error);
                if (!res.headersSent) {
                    res.status(500).json({
                        success: false,
                        message: 'Failed to start PC control process',
                        error: error.message,
                        timestamp: new Date().toISOString(),
                        status: 'error'
                    });
                }
            });
        });

        this.app.post('/api/pc/start', (req, res) => {
            const { exec } = require('child_process');
            const scriptPath = path.join(__dirname, 'shellscripts', 'post.sh');

            console.log('PC start command initiated');

            // Execute the start script with 30-second timeout
            const child = exec(`bash "${scriptPath}"`, { timeout: 30000 }, (error, stdout, stderr) => {
                if (error) {
                    console.error('PC start script error:', error);

                    // Handle timeout specifically
                    if (error.killed && error.signal === 'SIGTERM') {
                        return res.status(408).json({
                            success: false,
                            message: 'PC start command timed out after 30 seconds',
                            timestamp: new Date().toISOString(),
                            status: 'timeout'
                        });
                    }

                    return res.status(500).json({
                        success: false,
                        message: 'Failed to execute PC start command',
                        error: error.message,
                        timestamp: new Date().toISOString(),
                        status: 'error'
                    });
                }

                console.log('PC start script completed successfully');
                if (stdout) console.log('Start script stdout:', stdout);
                if (stderr) console.log('Start script stderr:', stderr);

                res.json({
                    success: true,
                    message: 'PC start command executed successfully',
                    timestamp: new Date().toISOString(),
                    status: 'starting'
                });

                // Broadcast immediate status update after start command
                setTimeout(() => {
                    this.broadcastPCStatus();
                }, 2000);
            });

            // Handle process errors
            child.on('error', (error) => {
                console.error('PC start process error:', error);
                if (!res.headersSent) {
                    res.status(500).json({
                        success: false,
                        message: 'Failed to start PC control process',
                        error: error.message,
                        timestamp: new Date().toISOString(),
                        status: 'error'
                    });
                }
            });
        });

        this.app.post('/api/pc/shutdown', (req, res) => {
            const { exec } = require('child_process');
            const scriptPath = path.join(__dirname, 'shellscripts', 'shutdown.sh');

            console.log('PC shutdown command initiated');

            // Execute the shutdown script with 30-second timeout
            const child = exec(`bash "${scriptPath}"`, { timeout: 30000 }, (error, stdout, stderr) => {
                if (error) {
                    console.error('PC shutdown script error:', error);

                    // Handle timeout specifically
                    if (error.killed && error.signal === 'SIGTERM') {
                        return res.status(408).json({
                            success: false,
                            message: 'PC shutdown command timed out after 30 seconds',
                            timestamp: new Date().toISOString(),
                            status: 'timeout'
                        });
                    }

                    return res.status(500).json({
                        success: false,
                        message: 'Failed to execute PC shutdown command',
                        error: error.message,
                        timestamp: new Date().toISOString(),
                        status: 'error'
                    });
                }

                console.log('PC shutdown script completed successfully');
                if (stdout) console.log('Shutdown script stdout:', stdout);
                if (stderr) console.log('Shutdown script stderr:', stderr);

                res.json({
                    success: true,
                    message: 'PC shutdown command executed successfully',
                    timestamp: new Date().toISOString(),
                    status: 'shutting_down'
                });

                // Broadcast immediate status update after shutdown command
                setTimeout(() => {
                    this.broadcastPCStatus();
                }, 2000);
            });

            // Handle process errors
            child.on('error', (error) => {
                console.error('PC shutdown process error:', error);
                if (!res.headersSent) {
                    res.status(500).json({
                        success: false,
                        message: 'Failed to start PC control process',
                        error: error.message,
                        timestamp: new Date().toISOString(),
                        status: 'error'
                    });
                }
            });
        });

        // Server control endpoints
        this.app.post('/api/server/restart', (req, res) => {
            try {
                // This would restart the bot process
                res.json({ success: true, message: 'Bot restart initiated' });
                setTimeout(() => {
                    process.exit(0); // Exit gracefully, systemd will restart
                }, 1000);
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        // Services/ports information endpoint
        this.app.get('/api/services', (req, res) => {
            try {
                const config = require('./config.json');
                const services = config.services || [];
                
                // Get the Pi's IP address for services running on the Pi
                const { networkInterfaces } = require('os');
                const nets = networkInterfaces();
                let piIP = 'localhost';
                
                for (const name of Object.keys(nets)) {
                    for (const net of nets[name]) {
                        if (net.family === 'IPv4' && !net.internal) {
                            piIP = net.address;
                            break;
                        }
                    }
                }

                // Replace 'localhost' with actual Pi IP for services on the Pi
                const servicesWithURLs = services.map(service => {
                    const host = service.host === 'localhost' ? piIP : service.host;
                    const url = `${service.protocol}://${host}:${service.port}`;
                    return {
                        ...service,
                        host: host,
                        url: url
                    };
                });

                res.json({
                    success: true,
                    services: servicesWithURLs,
                    timestamp: new Date().toISOString()
                });
            } catch (error) {
                res.status(500).json({ 
                    success: false, 
                    error: error.message 
                });
            }
        });

        // IP addresses endpoints
        this.app.get('/api/ip-addresses', (req, res) => {
            try {
                const config = require('./config.json');
                const ipAddresses = config.ipAddresses || [];
                
                res.json({
                    success: true,
                    ipAddresses: ipAddresses,
                    timestamp: new Date().toISOString()
                });
            } catch (error) {
                res.status(500).json({ 
                    success: false, 
                    error: error.message 
                });
            }
        });

        this.app.post('/api/ip-addresses', (req, res) => {
            try {
                const fs = require('fs');
                const path = require('path');
                const configPath = path.join(__dirname, 'config.json');
                
                // Validate request body
                if (!req.body || !Array.isArray(req.body.ipAddresses)) {
                    return res.status(400).json({
                        success: false,
                        error: 'Invalid request: ipAddresses must be an array'
                    });
                }

                // Validate each IP entry
                for (const entry of req.body.ipAddresses) {
                    if (!entry.label || !entry.ip) {
                        return res.status(400).json({
                            success: false,
                            error: 'Each IP entry must have both label and ip fields'
                        });
                    }
                }

                // Load current config
                const config = require('./config.json');
                
                // Update IP addresses
                config.ipAddresses = req.body.ipAddresses;
                
                // Save config
                const jsonContent = JSON.stringify(config, null, 4);
                fs.writeFileSync(configPath, jsonContent, 'utf8');
                
                res.json({
                    success: true,
                    message: 'IP addresses updated successfully',
                    ipAddresses: config.ipAddresses,
                    timestamp: new Date().toISOString()
                });
            } catch (error) {
                res.status(500).json({ 
                    success: false, 
                    error: error.message 
                });
            }
        });

        // Websites endpoints
        this.app.get('/api/websites', (req, res) => {
            try {
                const config = require('./config.json');
                const websites = config.websites || [];
                
                res.json({
                    success: true,
                    websites: websites,
                    timestamp: new Date().toISOString()
                });
            } catch (error) {
                res.status(500).json({ 
                    success: false, 
                    error: error.message 
                });
            }
        });

        this.app.post('/api/websites', (req, res) => {
            try {
                const fs = require('fs');
                const path = require('path');
                const configPath = path.join(__dirname, 'config.json');
                
                // Validate request body
                if (!req.body || !Array.isArray(req.body.websites)) {
                    return res.status(400).json({
                        success: false,
                        error: 'Invalid request: websites must be an array'
                    });
                }

                // Validate each website entry
                for (const entry of req.body.websites) {
                    if (!entry.name || !entry.url) {
                        return res.status(400).json({
                            success: false,
                            error: 'Each website entry must have both name and url fields'
                        });
                    }
                }

                // Load current config
                const config = require('./config.json');
                
                // Update websites
                config.websites = req.body.websites;
                
                // Save config
                const jsonContent = JSON.stringify(config, null, 4);
                fs.writeFileSync(configPath, jsonContent, 'utf8');
                
                res.json({
                    success: true,
                    message: 'Websites updated successfully',
                    websites: config.websites,
                    timestamp: new Date().toISOString()
                });
            } catch (error) {
                res.status(500).json({ 
                    success: false, 
                    error: error.message 
                });
            }
        });
    }

    setupSocketIO() {
        this.io.on('connection', (socket) => {
            console.log('Client connected to dashboard');

            socket.on('disconnect', () => {
                console.log('Client disconnected from dashboard');
            });
        });
    }

    async broadcastPCStatus() {
        try {
            const monitor = this.getPcMonitor();
            const status = await monitor.check();
            this.io.emit('pcStatusUpdate', { pcStatus: status.pc.toUpperCase(), pcIP: monitor.host, timestamp: status.checkedAt, botStatus: 'ONLINE' });
        } catch (error) {
            console.error('Error broadcasting PC status:', error.message);
        }
    }

    // Method to get current PC status synchronously for API calls (kept for potential future use)
    getCurrentPCStatus() {
        return new Promise((resolve) => {
            const { exec } = require('child_process');
            const config = require('./config.json');

            exec(`ping -c 1 ${config.serverip}`, (err) => {
                resolve({
                    pcStatus: err ? 'OFFLINE' : 'ONLINE',
                    pcIP: config.serverip,
                    timestamp: new Date().toISOString(),
                    botStatus: 'ONLINE'
                });
            });
        });
    }
    // Method to be called from index.js when PC status changes
    notifyPCStatusChange(status) {
        const pcStatus = {
            pcStatus: status.toUpperCase(),
            pcIP: require('./config.json').serverip,
            timestamp: new Date().toISOString(),
            botStatus: 'ONLINE'
        };

        console.log(`[WebServer] PC status change notification: ${pcStatus.pcStatus}`);
        this.io.emit('pcStatusUpdate', pcStatus);
    }

    start() {
        this.server.listen(this.port, '0.0.0.0', () => {
            console.log(`🌐 Web dashboard running at http://localhost:${this.port}`);
            console.log(`📊 Dashboard URL: http://localhost:${this.port}/dashboard`);

            // Try to get the Pi's IP address for remote access
            const { networkInterfaces } = require('os');
            const nets = networkInterfaces();
            let ipAddress = 'localhost';

            // Find a non-internal IPv4 address
            for (const name of Object.keys(nets)) {
                for (const net of nets[name]) {
                    if (net.family === 'IPv4' && !net.internal) {
                        ipAddress = net.address;
                        break;
                    }
                }
            }

            console.log(`🌍 Remote access URL: http://${ipAddress}:${this.port}/dashboard`);
        });

        // PC status checking every 2 minutes for more responsive button updates
        setInterval(() => {
            this.broadcastPCStatus();
        }, 120000); // 2 minutes

        // Initial PC status broadcast after startup
        setTimeout(() => {
            this.broadcastPCStatus();
        }, 5000);
    }

    getURL() {
        // Try to get the Pi's IP address for remote access
        const { networkInterfaces } = require('os');
        const nets = networkInterfaces();
        let ipAddress = 'localhost';

        // Find a non-internal IPv4 address
        for (const name of Object.keys(nets)) {
            for (const net of nets[name]) {
                if (net.family === 'IPv4' && !net.internal) {
                    ipAddress = net.address;
                    break;
                }
            }
        }

        return `http://${ipAddress}:${this.port}/dashboard`;
    }
}

module.exports = WebServer;
