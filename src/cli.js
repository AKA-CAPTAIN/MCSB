#!/usr/bin/env node
'use strict';

// Terminal control panel: arrow keys + Enter, no external dependencies.
// Manage servers and accounts, discover LAN worlds, and launch the bot
// with inherited stdio so its logs stay visible.

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawn } = require('child_process');
const {
  loadStore, saveStore, mergeServers, upsertServer, removeServer,
  markRecent, validateServerInput,
} = require('./serverStore');
const { discoverLan } = require('./lan');

const CLEAR = '\x1b[2J\x1b[H';
const REVERSE = '\x1b[7m';
const RESET = '\x1b[0m';
const DIM = '\x1b[2m';

function readConfigServers() {
  try {
    const raw = fs.readFileSync(path.join(__dirname, '..', 'config', 'default.json'), 'utf8');
    return JSON.parse(raw).servers || {};
  } catch {
    return {};
  }
}

class App {
  constructor() {
    this.store = loadStore();
    this.serverList = mergeServers(readConfigServers(), this.store.servers, this.store.recent);
    this.view = 'main';
    this.selected = 0;
    this.message = '';
    this.form = null;
    this.lan = null;
    this.lanScanning = false;

    readline.emitKeypressEvents(process.stdin);
    this.onKey = (str, key) => this.handleKey(str, key);
    this.startInput();

    process.stdout.on('resize', () => this.render());
    this.render();
  }

  startInput() {
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('keypress', this.onKey);
  }

  stopInput() {
    process.stdin.removeListener('keypress', this.onKey);
    try { process.stdin.setRawMode(false); } catch { /* noop */ }
    process.stdin.pause();
  }

  quit() {
    this.stopInput();
    process.stdout.write(CLEAR);
    process.exit(0);
  }

  refreshServers() {
    this.serverList = mergeServers(readConfigServers(), this.store.servers, this.store.recent);
    this.selected = Math.max(0, Math.min(this.selected, this.menuItems().length - 1));
  }

  menuItems() {
    const items = this.serverList.map((s) => ({
      kind: 'server',
      server: s,
      label: `${pad(s.name, 18)} ${s.host}:${s.port}  ${s.auth === 'microsoft' ? 'premium' : 'offline'}`,
    }));
    items.push({ kind: 'action', label: '+ Add server', action: () => this.openServerForm(null) });
    items.push({ kind: 'action', label: '+ Find LAN servers', action: () => this.openLan() });
    items.push({ kind: 'action', label: '= View activity log', action: () => this.openLog() });
    items.push({ kind: 'action', label: '* Settings (account, profile)', action: () => this.openSettings() });
    items.push({ kind: 'action', label: 'x Quit', action: () => this.quit() });
    return items;
  }

  render() {
    const lines = [];
    lines.push('  mc-survival-bot  -  terminal control');
    lines.push(`  ${DIM}Minecraft 1.21.11 survival bot${RESET}`);
    lines.push('');

    if (this.view === 'main') this.renderMain(lines);
    else if (this.view === 'form') this.renderForm(lines);
    else if (this.view === 'lan') this.renderLan(lines);
    else if (this.view === 'log') this.renderLog(lines);

    lines.push('');
    if (this.message) lines.push(`  ${this.message}`);
    process.stdout.write(CLEAR + lines.join('\n') + '\n');
  }

  renderMain(lines) {
    const items = this.menuItems();
    if (this.selected >= items.length) this.selected = items.length - 1;
    lines.push(`  ${DIM}Servers${RESET}`);
    items.forEach((item, i) => {
      const active = i === this.selected;
      lines.push(`  ${active ? '>' : ' '} ${active ? REVERSE : ''}${item.label}${active ? RESET : ''}`);
    });
    lines.push('');
    lines.push(`  ${DIM}up/down: move   enter: select   e: edit   d: delete   q: quit${RESET}`);
  }

  renderForm(lines) {
    const f = this.form;
    lines.push(`  ${f.title}`);
    lines.push('');
    f.fields.forEach((field, i) => {
      const active = i === f.index;
      const value = field.options
        ? ` < ${field.value} >`
        : `${field.value}${active ? '_' : ''}`;
      lines.push(`  ${active ? '>' : ' '} ${pad(field.label, 10)} ${active ? REVERSE : ''}${value}${active ? RESET : ''}`);
    });
    lines.push('');
    lines.push(`  ${DIM}type to edit   up/down: field   ${f.fields.some((x) => x.options) ? 'left/right: choose   ' : ''}enter: ${f.index === f.fields.length - 1 ? 'save' : 'next'}   esc: cancel${RESET}`);
  }

  renderLan(lines) {
    lines.push(`  ${DIM}LAN worlds (multicast 224.0.2.60)${RESET}`);
    lines.push('');
    if (this.lanScanning) lines.push('  scanning...');
    else if (!this.lan || !this.lan.length) lines.push('  no LAN worlds found');
    else {
      this.lan.forEach((s, i) => {
        const active = i === this.selected;
        const label = `${pad(s.motd, 22)} ${s.host}:${s.port}`;
        lines.push(`  ${active ? '>' : ' '} ${active ? REVERSE : ''}${label}${active ? RESET : ''}`);
      });
    }
    lines.push('');
    lines.push(`  ${DIM}up/down: move   enter: add to list   c: connect now   r: rescan   esc: back${RESET}`);
  }

  handleKey(str, key = {}) {
    if (key.ctrl && key.name === 'c') {
      if (this.view === 'main') this.quit();
      else {
        this.view = 'main';
        this.form = null;
        this.render();
      }
      return;
    }

    if (this.view === 'main') return this.handleMainKey(str, key);
    if (this.view === 'form') return this.handleFormKey(str, key);
    if (this.view === 'lan') return this.handleLanKey(str, key);
    if (this.view === 'log') return this.handleLogKey(str, key);
  }

  handleMainKey(str, key) {
    const items = this.menuItems();
    if (key.name === 'up' || str === 'k') {
      this.selected = (this.selected - 1 + items.length) % items.length;
    } else if (key.name === 'down' || str === 'j') {
      this.selected = (this.selected + 1) % items.length;
    } else if (key.name === 'return') {
      const item = items[this.selected];
      if (!item) return;
      if (item.kind === 'server') this.connect(item.server);
      else item.action();
    } else if (str === 'q') {
      this.quit();
    } else if (str === 'e' && items[this.selected]?.kind === 'server') {
      this.openServerForm(items[this.selected].server);
    } else if (str === 'd' && items[this.selected]?.kind === 'server') {
      const name = items[this.selected].server.name;
      if (removeServer(this.store, name)) {
        saveStore(this.store);
        this.refreshServers();
        this.message = `Removed ${name}`;
      } else {
        this.message = `${name} comes from config; remove it there`;
      }
    }
    this.render();
  }

  handleFormKey(str, key) {
    const f = this.form;
    const field = f.fields[f.index];
    if (key.name === 'escape') {
      this.view = 'main';
      this.form = null;
      this.message = '';
    } else if (key.name === 'up') {
      f.index = (f.index - 1 + f.fields.length) % f.fields.length;
    } else if (key.name === 'down' || key.name === 'tab') {
      f.index = (f.index + 1) % f.fields.length;
    } else if (key.name === 'left' || key.name === 'right') {
      if (field.options) {
        const i = field.options.indexOf(field.value);
        field.value = field.options[(i + (key.name === 'right' ? 1 : -1) + field.options.length) % field.options.length];
      }
    } else if (key.name === 'return') {
      if (f.index === f.fields.length - 1) {
        const values = Object.fromEntries(f.fields.map((x) => [x.key, x.value]));
        if (f.onSave(values)) {
          this.view = 'main';
          this.form = null;
        }
      } else {
        f.index += 1;
      }
    } else if (key.name === 'backspace') {
      if (!field.options) field.value = field.value.slice(0, -1);
    } else if (str && /^[ -~]$/.test(str) && !field.options) {
      field.value += str;
    }
    this.render();
  }

  handleLanKey(str, key) {
    if (key.name === 'escape') {
      this.view = 'main';
    } else if (str === 'r') {
      this.openLan();
      return;
    } else if (key.name === 'up' && this.lan?.length) {
      this.selected = (this.selected - 1 + this.lan.length) % this.lan.length;
    } else if (key.name === 'down' && this.lan?.length) {
      this.selected = (this.selected + 1) % this.lan.length;
    } else if (key.name === 'return' && this.lan?.length) {
      const found = this.lan[this.selected];
      this.openServerForm({
        name: sanitizeName(found.motd),
        host: found.host,
        port: found.port,
        auth: 'offline',
        username: this.store.account.username,
        version: 'auto',
      });
      return;
    } else if (str === 'c' && this.lan?.length) {
      const found = this.lan[this.selected];
      this.connect({
        name: sanitizeName(found.motd),
        host: found.host,
        port: found.port,
        auth: 'offline',
        username: this.store.account.username,
        version: 'auto',
      });
      return;
    }
    this.render();
  }

  renderLog(lines) {
    const all = this.logLines || [];
    const windowSize = 18;
    const end = all.length - this.logOffset;
    const start = Math.max(0, end - windowSize);
    lines.push(`  ${DIM}Activity log (${all.length} lines loaded, ${this.logOffset} back from end)${RESET}`);
    lines.push('');
    if (!all.length) lines.push('  log is empty');
    for (const line of all.slice(start, end)) {
      let display = line;
      try {
        const entry = JSON.parse(line);
        if (entry.kind === 'trace') {
          display = `${entry.ts.slice(11, 19)} trace pos=${fmtPoint(entry.pos)} task=${entry.task ?? '-'} mode=${entry.mode ?? '-'} target=${entry.target ?? '-'} hp=${entry.health ?? '?'}`;
        } else if (entry.kind === 'log') {
          display = `${entry.ts.slice(11, 19)} ${String(entry.level).toUpperCase().padEnd(5)} ${entry.message}`;
        } else {
          display = `${entry.ts.slice(11, 19)} ${entry.kind} ${JSON.stringify({ ...entry, ts: undefined, kind: undefined })}`;
        }
      } catch { /* raw line */ }
      lines.push(`  ${display.slice(0, 160)}`);
    }
    lines.push('');
    lines.push(`  ${DIM}up/down: scroll   r: reload   esc: back${RESET}`);
  }

  handleLogKey(str, key) {
    const len = (this.logLines || []).length;
    if (key.name === 'escape') {
      this.view = 'main';
    } else if (key.name === 'up') {
      this.logOffset = Math.min(this.logOffset + 1, Math.max(0, len - 1));
    } else if (key.name === 'down') {
      this.logOffset = Math.max(0, this.logOffset - 1);
    } else if (str === 'r') {
      this.logLines = readTail(path.join(__dirname, '..', 'data', 'activity.log'), 500);
      this.logOffset = 0;
    }
    this.render();
  }

  openLog() {
    this.view = 'log';
    this.logLines = readTail(path.join(__dirname, '..', 'data', 'activity.log'), 500);
    this.logOffset = 0;
    this.render();
  }

  openServerForm(server) {
    this.view = 'form';
    this.message = '';
    this.form = {
      title: server ? `Edit server: ${server.name}` : 'Add server',
      fields: [
        { key: 'name', label: 'Name', value: server?.name ?? '' },
        { key: 'host', label: 'Host', value: server?.host ?? '127.0.0.1' },
        { key: 'port', label: 'Port', value: String(server?.port ?? 25565) },
        { key: 'auth', label: 'Auth', value: server?.auth ?? this.store.account.auth, options: ['offline', 'microsoft'] },
        { key: 'username', label: 'Username', value: server?.username ?? this.store.account.username },
        { key: 'version', label: 'Version', value: server?.version ?? 'auto' },
      ],
      index: 0,
      onSave: (values) => {
        const check = validateServerInput(values);
        if (!check.ok) {
          this.message = check.errors.join('; ');
          return false;
        }
        check.server.version = String(values.version || '1.21.11').trim();
        upsertServer(this.store, check.server);
        saveStore(this.store);
        this.refreshServers();
        this.message = `Saved ${check.server.name}`;
        return true;
      },
    };
    this.render();
  }

  openSettings() {
    this.view = 'form';
    this.message = '';
    this.form = {
      title: 'Settings',
      fields: [
        { key: 'username', label: 'Default user', value: this.store.account.username },
        { key: 'auth', label: 'Default auth', value: this.store.account.auth, options: ['offline', 'microsoft'] },
        { key: 'profile', label: 'Perf profile', value: this.store.profile, options: ['light', 'balanced', 'aggressive'] },
      ],
      index: 0,
      onSave: (values) => {
        this.store.account = { username: values.username.trim() || 'SurvivalBot', auth: values.auth };
        this.store.profile = values.profile;
        saveStore(this.store);
        this.message = 'Settings saved';
        return true;
      },
    };
    this.render();
  }

  async openLan() {
    this.view = 'lan';
    this.lan = null;
    this.lanScanning = true;
    this.selected = 0;
    this.render();
    const found = await discoverLan({ timeoutMs: 3500 });
    this.lan = found;
    this.lanScanning = false;
    this.render();
  }

  connect(server) {
    markRecent(this.store, server.name);
    saveStore(this.store);
    this.launch(server);
  }

  launch(server) {
    const args = [
      path.join(__dirname, 'index.js'),
      '--host', server.host,
      '--port', String(server.port),
      '--username', server.username || this.store.account.username,
      '--profile', this.store.profile,
      '--version', server.version || 'auto',
    ];
    args.push(server.auth === 'microsoft' ? '--microsoft' : '--offline');

    this.stopInput();
    process.stdout.write(CLEAR);
    console.log(`Launching bot on ${server.host}:${server.port} (${server.auth}) - Ctrl+C to stop and return\n`);

    const child = spawn(process.execPath, args, {
      stdio: 'inherit',
      cwd: path.join(__dirname, '..'),
    });
    child.on('close', (code) => {
      this.startInput();
      this.message = code === 0
        ? 'Bot exited (code 0). If unexpected, read the log above: usually a kick (version mismatch, whitelist, name taken) or the world closing.'
        : `Bot exited (code ${code ?? '?'}).`;
      this.view = 'main';
      this.refreshServers();
      this.render();
    });
  }
}

function pad(text, width) {
  const s = String(text);
  return s.length >= width ? s.slice(0, width) : s + ' '.repeat(width - s.length);
}

function readTail(file, maxLines) {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-maxLines);
  } catch {
    return [];
  }
}

function fmtPoint(p) {
  return p ? `${p.x}, ${p.y}, ${p.z}` : '?';
}

function sanitizeName(text) {
  return String(text || 'lan').replace(/[^\w\u0600-\u06FF -]/g, '').trim().slice(0, 24) || 'lan';
}

if (!process.stdin.isTTY) {
  console.error('The terminal UI needs an interactive terminal (TTY).');
  process.exit(1);
}

new App();
