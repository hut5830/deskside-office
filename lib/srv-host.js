'use strict';
/* Runs one project server's command for lib/servers.js:  node srv-host.js <log file> <command>
 * Deskside Office starts this small process detached, so it is outside Node's kill-on-close job on Windows and the
 * server lives through a self-restart. (A detached shell on Windows has no console and its output never reaches
 * the log file; a detached node does, and the shell it starts the normal way is fine.) Exits with the command's code. */
const fs = require('fs');
const { spawn } = require('child_process');

function run(log, command) {
  const fd = fs.openSync(log, 'a');
  const child = spawn(command, { shell: true, windowsHide: true, stdio: ['ignore', fd, fd] });
  fs.closeSync(fd);
  child.on('error', (e) => { try { fs.appendFileSync(log, `\n${e.message}\n`); } catch { /* */ } process.exit(127); });
  child.on('exit', (code) => process.exit(code == null ? 1 : code));
}

module.exports = { run };
if (require.main === module) run(process.argv[2], process.argv[3]);
