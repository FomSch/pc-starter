const { execFile } = require('child_process');
const net = require('net');
const fs = require('fs');
const path = require('path');

// No shell interpolation: the configured target is passed as one argument.
function ping(host) {
  return new Promise(resolve => {
    execFile('ping', ['-c', '1', '-W', '2', host], { timeout: 4000 }, error => {
      if (!error) return resolve('online');
      resolve(typeof error.code === 'number' && error.code === 1 ? 'offline' : 'unknown');
    });
  });
}
function tcp(host, port) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host, port });
    const finish = result => { socket.destroy(); resolve(result); };
    socket.setTimeout(3000);
    socket.once('connect', () => finish('ready'));
    socket.once('timeout', () => finish('unavailable'));
    socket.once('error', () => finish('unavailable'));
  });
}

class PcMonitor {
  constructor({ host, remotePort, logPath, checkPing = ping, checkTcp = tcp, runSignal, runShutdownSignal = runSignal, now = () => new Date() }) {
    this.host = host; this.remotePort = remotePort; this.logPath = logPath;
    this.checkPing = checkPing; this.checkTcp = checkTcp; this.runSignal = runSignal; this.runShutdownSignal = runShutdownSignal; this.now = now;
    this.state = { pc: 'unknown', remote: 'unconfigured', checkedAt: null, operation: 'idle' };
    this.events = [];
    try { this.events = fs.readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean).slice(-100).map(line => JSON.parse(line)); } catch (_) { /* no history yet */ }
  }
  record(type, message) {
    const event = { type, message, timestamp: this.now().toISOString() };
    this.events.push(event); this.events = this.events.slice(-100);
    try { fs.appendFileSync(this.logPath, JSON.stringify(event) + '\n', { mode: 0o600 }); } catch (error) { console.error('Activity log:', error.message); }
    return event;
  }
  async check() {
    const previous = this.state.pc;
    const pc = await this.checkPing(this.host);
    const remote = !this.remotePort ? 'unconfigured' : pc === 'unknown' ? 'unknown' : await this.checkTcp(this.host, this.remotePort);
    this.state = { ...this.state, pc, remote, checkedAt: this.now().toISOString() };
    if (previous !== pc) this.record('status', `PC: ${pc}`);
    return this.state;
  }
  async start() {
    if (this.state.operation !== 'idle') throw new Error('operation_in_progress');
    this.state.operation = 'starting';
    try {
      const current = await this.check();
      if (current.pc !== 'offline') throw new Error(current.pc === 'online' ? 'already_online' : 'status_unknown');
      await this.runSignal();
      this.record('start', 'Startsignal gesendet');
      return this.state;
    } catch (error) {
      this.state.operation = 'idle'; this.record('error', `Start nicht ausgeführt: ${error.message}`); throw error;
    }
  }
  async shutdown() {
    if (this.state.operation !== 'idle') throw new Error('operation_in_progress');
    this.state.operation = 'shutting_down';
    try {
      const current = await this.check();
      if (current.pc !== 'online') throw new Error(current.pc === 'offline' ? 'already_offline' : 'status_unknown');
      await this.runShutdownSignal();
      this.record('shutdown', 'Ausschaltsignal gesendet');
      return this.state;
    } catch (error) {
      this.state.operation = 'idle'; this.record('error', `Ausschalten nicht ausgeführt: ${error.message}`); throw error;
    }
  }
  finishStart(success) { this.state.operation = 'idle'; this.record('start', success ? 'PC erreichbar' : 'Zeitüberschreitung beim Start'); }
  finishShutdown(success) { this.state.operation = 'idle'; this.record('shutdown', success ? 'PC nicht mehr erreichbar' : 'Zeitüberschreitung beim Ausschalten'); }
}
module.exports = { PcMonitor, ping, tcp };
