import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'thedailydeploy',
    compatibilityDate: '2026-06-15',
    compatibilityFlags: ['nodejs_compat'],
  },
});
