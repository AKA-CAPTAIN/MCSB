'use strict';

const dgram = require('dgram');

// Minecraft LAN worlds announce themselves over UDP multicast
// 224.0.2.60:4445 with "[MOTD]name[/MOTD][AD]port[/AD]".

function parseLanMotd(message) {
  if (typeof message !== 'string') return null;
  const motd = message.match(/\[MOTD\]([\s\S]*?)\[\/MOTD\]/);
  const ad = message.match(/\[AD\](\d+)\[\/AD\]/);
  if (!ad) return null;
  const port = Number(ad[1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { motd: motd ? motd[1].trim() : 'LAN world', port };
}

function discoverLan({ timeoutMs = 3000 } = {}) {
  return new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const found = new Map();
    let done = false;

    function finish() {
      if (done) return;
      done = true;
      try { socket.dropMembership('224.0.2.60'); } catch { /* noop */ }
      try { socket.close(); } catch { /* noop */ }
      resolve([...found.values()]);
    }

    socket.on('message', (msg, rinfo) => {
      const parsed = parseLanMotd(msg.toString('utf8'));
      if (!parsed) return;
      found.set(`${rinfo.address}:${parsed.port}`, {
        host: rinfo.address,
        port: parsed.port,
        motd: parsed.motd,
      });
    });
    socket.on('error', finish);
    socket.bind(4445, () => {
      try {
        socket.addMembership('224.0.2.60');
      } catch {
        finish();
        return;
      }
      setTimeout(finish, timeoutMs).unref?.();
    });
  });
}

module.exports = { parseLanMotd, discoverLan };
