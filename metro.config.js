const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Add support for src/ directory alias
config.resolver.alias = {
  '@': './src',
};

module.exports = config;