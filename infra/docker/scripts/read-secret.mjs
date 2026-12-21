import { readFileSync } from 'node:fs';

/** Prefer Compose/.env values; fall back to T05 file mounts. Never log the value. */
export function readSecret(fileName, envName, pattern) {
  const fromEnv = process.env[envName]?.trim();
  const value = fromEnv || readFileSecret(fileName);
  if (!value) throw new Error('Missing required secret: ' + envName);
  if (pattern && !pattern.test(value)) throw new Error('Invalid secret format: ' + envName);
  return value;
}

function readFileSecret(fileName) {
  try {
    return readFileSync('/run/secrets/' + fileName, 'utf8').trim();
  } catch {
    return '';
  }
}
