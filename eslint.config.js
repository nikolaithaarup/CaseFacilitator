const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");
const globals = require("globals");

module.exports = defineConfig([
  ...expoConfig,
  {
    ignores: [".expo/**", "dist/**", "api/_lib/workflow.mjs", "web-build/**", "node_modules/**"],
  },
  {
    files: ["data/**/*.js", "scripts/**/*.js", "tools/**/*.js", "tests/**/*.cjs","scripts/**/*.cjs"],
    languageOptions: { globals: globals.node },
  },
  {
    rules: { "import/no-named-as-default": "off" },
  },
]);
