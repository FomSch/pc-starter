const WebServer = require('./webserver');

try {
  const config = require('./config.json');
  if (typeof config.serverip !== 'string' || !config.serverip.trim()) throw new Error('serverip fehlt');
  new WebServer().start();
} catch (error) {
  console.error('Konfiguration konnte nicht geladen werden: ' + error.message);
  console.error('config.json anhand von config.example.json einrichten.');
  process.exitCode = 1;
}
