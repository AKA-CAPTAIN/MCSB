'use strict';

// Lightweight config validation: catches typos and impossible values
// before the bot connects, instead of failing deep inside a task.

function validateConfig(config = {}) {
  const warnings = [];
  const server = config.server || {};

  if (!server.host || typeof server.host !== 'string') warnings.push('server.host must be a non-empty string');
  if (server.port != null && (!Number.isInteger(server.port) || server.port < 1 || server.port > 65535)) {
    warnings.push('server.port must be an integer between 1 and 65535');
  }
  if (!['offline', 'microsoft'].includes(server.auth)) {
    warnings.push("server.auth must be 'offline' or 'microsoft'");
  }
  if (!server.username) warnings.push('server.username is empty');

  const threat = config.threat || {};
  for (const [key, value] of Object.entries(threat.weights || {})) {
    if (typeof value !== 'number' || value < 0) warnings.push(`threat.weights.${key} must be a number >= 0`);
  }
  if ((threat.fleeThreshold ?? 4.5) <= (threat.engageThreshold ?? 2)) {
    warnings.push('threat.fleeThreshold should be greater than threat.engageThreshold');
  }

  const scan = config.scan || {};
  if (scan.step != null && (!Number.isInteger(scan.step) || scan.step < 1)) warnings.push('scan.step must be an integer >= 1');
  if (scan.radius != null && scan.radius < 1) warnings.push('scan.radius must be >= 1');

  const perf = config.performance || {};
  if (perf.maxMapEntries != null && perf.maxMapEntries < 1000) {
    warnings.push('performance.maxMapEntries below 1000 will prune aggressively');
  }

  return warnings;
}

function applyProfile(config, name) {
  const profile = name || config.performance?.profile;
  if (!profile || profile === 'balanced') return config;
  config.scan = config.scan || {};
  config.automation = config.automation || {};
  config.performance = config.performance || {};
  if (profile === 'light') {
    config.scan.radius = Math.min(config.scan.radius ?? 24, 12);
    config.scan.intervalMs = Math.max(config.scan.intervalMs ?? 30000, 60000);
    config.automation.intervalMs = Math.max(config.automation.intervalMs ?? 5000, 8000);
    config.performance.lagThresholdMs = Math.min(config.performance.lagThresholdMs ?? 80, 50);
  } else if (profile === 'aggressive') {
    config.scan.radius = Math.max(config.scan.radius ?? 24, 32);
    config.scan.intervalMs = Math.min(config.scan.intervalMs ?? 30000, 20000);
    config.automation.intervalMs = Math.min(config.automation.intervalMs ?? 5000, 3000);
  }
  return config;
}

module.exports = { validateConfig, applyProfile };
