'use strict';

const mc = require('minecraft-protocol');

// Detect the server's Minecraft version with a status ping and pick the
// closest version mineflayer/minecraft-protocol actually supports.

function supportedVersions() {
  return mc.supportedVersions || [];
}

function pickSupportedVersion(name, supported = supportedVersions()) {
  if (!name) return null;
  if (supported.includes(name)) return name;
  const base = String(name).split(/[ -]/)[0];
  if (supported.includes(base)) return base;
  const m = String(name).match(/^(\d+)\.(\d+)/);
  if (m) {
    const series = supported.filter((v) => v.startsWith(`${m[1]}.${m[2]}.`));
    if (series.length) {
      const numeric = (v) => v.split('.').slice(0, 3).map((n) => Number(n) || 0);
      series.sort((a, b) => {
        const [na, nb] = [numeric(a), numeric(b)];
        for (let i = 0; i < 3; i += 1) if (na[i] !== nb[i]) return nb[i] - na[i];
        return 0;
      });
      return series[0];
    }
  }
  return null;
}

function isPrivateHost(host) {
  if (!host) return false;
  const h = String(host).toLowerCase();
  if (h === 'localhost' || h === '::1') return true;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 169 && b === 254);
}

function detectVersion(host, port, timeoutMs = 4000) {
  const ping = new Promise((resolve, reject) => {
    mc.ping({ host, port, closeTimeout: timeoutMs }, (err, res) => (err ? reject(err) : resolve(res)));
  });
  const timeout = new Promise((_, reject) => {
    const t = setTimeout(() => reject(new Error('ping timed out')), timeoutMs + 500);
    if (t.unref) t.unref();
  });
  return Promise.race([ping, timeout]).catch(() => null);
}

module.exports = { detectVersion, pickSupportedVersion, isPrivateHost, supportedVersions };
