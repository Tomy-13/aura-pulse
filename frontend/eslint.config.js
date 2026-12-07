import js from "@eslint/js";
import vue from "eslint-plugin-vue";
import prettier from "eslint-config-prettier";
import globals from "globals";

export default [
  { ignores: ["dist/", "test-results/", "playwright-report/"] },
  js.configs.recommended,
  ...vue.configs["flat/recommended"],
  { languageOptions: { globals: globals.browser } },
  {
    files: ["test/**/*.js", "*.config.js"],
    languageOptions: { globals: globals.node },
  },
  prettier,
];
