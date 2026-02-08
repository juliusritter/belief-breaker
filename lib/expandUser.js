import { homedir } from 'os';

/**
 * Expand ~ to the user's home directory
 * @param {string} path - Path that may start with ~
 * @returns {string} Expanded path
 */
export function expandUser(path) {
  if (!path || typeof path !== 'string') {
    return path;
  }
  if (path.startsWith('~/')) {
    return homedir() + path.slice(1);
  }
  if (path === '~') {
    return homedir();
  }
  return path;
}
