// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    rules: {
      // Data hooks set their loading state inside effects. Kept visible as a warning
      // until they are reworked together with the real API (WBS-14.3).
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
]);
