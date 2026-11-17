const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// @signalapp/libsignal-client and other Node-oriented crypto consumers expect
// Node's "crypto" module. React Native does not provide Node core modules.
// QuickCrypto is a native Node-crypto-compatible implementation for RN/Expo.
const quickCrypto = require.resolve('react-native-quick-crypto');
config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules || {}),
  crypto: quickCrypto,
};

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'crypto' || moduleName === 'node:crypto') {
    return context.resolveRequest(context, 'react-native-quick-crypto', platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
