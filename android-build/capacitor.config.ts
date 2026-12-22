import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ironbanner.tactics',
  appName: 'IronBanner Tactics',
  webDir: '../packages/client-ui/dist',
  server: {
    androidScheme: 'https'
  }
};

export default config;
