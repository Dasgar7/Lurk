import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.dasgar.lurk',
  appName: 'Lurk',
  webDir: 'dist',
  // Reuse the live Lurk web app so API routes, backend sessions and OAuth callbacks
  // continue to use the same production origin while the native shells are introduced.
  server: {
    url: 'https://lurk-7.vercel.app',
    cleartext: false,
    allowNavigation: ['lurk-7.vercel.app', 'lurk-backend-od55.onrender.com'],
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: '#18181B',
      showSpinner: false,
    },
    StatusBar: {
      style: 'LIGHT',
      backgroundColor: '#18181B',
    },
  },
};

export default config;
