import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../static/frontend/', import.meta.url));
export const inboxBuild = {
  root, base: './', configFile: false,
  plugins: [{
    name: 'inbox-proof-action', enforce: 'pre',
    resolveId(source, importer) {
      if (source === './LaunchCopy.jsx' && importer?.replaceAll('\\', '/').endsWith('/static/frontend/src.jsx')) {
        return resolve(root, 'inbox/InboxAction.jsx');
      }
    }
  }]
};
