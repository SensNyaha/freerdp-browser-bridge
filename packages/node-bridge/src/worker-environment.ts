import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export function workerEnvironment(
  platform: NodeJS.Platform,
  workerPath: string,
  source: NodeJS.ProcessEnv,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of [
    'SystemRoot',
    'WINDIR',
    'PATH',
    'LD_LIBRARY_PATH',
    ...(platform === 'linux' ? ['HOME'] : []),
  ]) {
    const value = source[key];
    if (value !== undefined) env[key] = value;
  }
  if (platform === 'win32') {
    // Match Linux WinPR SSPI so restricted-admin PasswordHash works, and
    // expose the bundled OpenSSL legacy provider needed for MD4/NTLM.
    env.WINPR_NATIVE_SSPI = '0';
    env.OPENSSL_MODULES = dirname(workerPath);
  } else if (platform === 'linux') {
    // Installed Linux workers place the OpenSSL legacy provider under
    // <prefix>/lib/ossl-modules next to the worker's bin directory.
    const modules = resolve(dirname(workerPath), '..', 'lib', 'ossl-modules');
    if (existsSync(join(modules, 'legacy.so'))) env.OPENSSL_MODULES = modules;
  }
  return env;
}
