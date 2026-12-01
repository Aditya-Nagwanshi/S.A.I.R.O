import { env } from '../config/env.js';

type Level = 'debug' | 'info' | 'warn' | 'error';
const order: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const REDACTIONS: string[] = [env.gemini.apiKey, env.security.sessionSecret, env.security.accessCode].filter(
  (secret) => secret.length >= 8,
);

export function redact(value: string): string {
  let output = value;
  for (const secret of REDACTIONS) {
    output = output.split(secret).join('[REDACTED]');
  }
  return output
    .replace(/(key=)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]');
}

function write(level: Level, message: string, context?: Record<string, unknown>): void {
  if (env.logLevel === 'silent' || order[level] < order[env.logLevel]) return;
  const timestamp = new Date().toISOString();
  let suffix = '';
  if (context && Object.keys(context).length > 0) {
    try {
      suffix = ` ${redact(JSON.stringify(context))}`;
    } catch {
      suffix = ' [unserialisable context]';
    }
  }
  const line = `[${timestamp}] ${level.toUpperCase().padEnd(5)} ${redact(message)}${suffix}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const logger = {
  debug: (message: string, context?: Record<string, unknown>) => write('debug', message, context),
  info: (message: string, context?: Record<string, unknown>) => write('info', message, context),
  warn: (message: string, context?: Record<string, unknown>) => write('warn', message, context),
  error: (message: string, context?: Record<string, unknown>) => write('error', message, context),
};
