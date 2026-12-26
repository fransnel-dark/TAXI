// Joue tous les scénarios en même temps : chacun a son chauffeur, dans un quartier différent.
const { spawn } = require('child_process'), path = require('path');
const noms = process.argv.length > 2 ? process.argv.slice(2) : ['course', 'coupures', 'colis', 'inscription'];
Promise.all(noms.map((n) => new Promise((fin) => {
  const p = spawn(process.execPath, [path.join(__dirname, n + '.js')]); let s = '';
  p.stdout.on('data', (d) => { s += d; }); p.stderr.on('data', (d) => { s += d; }); p.on('close', (c) => { console.log(`== ${n}\n${s.trim()}`); fin(c); });
}))).then((l) => process.exit(l.some(Boolean) ? 1 : 0));
