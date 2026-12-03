import babelParser from "@babel/eslint-parser";
import eslint from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";

const typedFiles = [
  "apps/desktop/**/*.{ts,tsx}",
  "packages/**/*.ts",
  "tests/**/*.ts",
  "config/**/*.mts",
];

export default [
  {
    ignores: ["node_modules/**", "**/dist/**", "out/**"],
  },
  eslint.configs.recommended,
  {
    files: typedFiles,
    languageOptions: {
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        ecmaVersion: "latest",
        sourceType: "module",
        babelOptions: {
          babelrc: false,
          configFile: false,
          parserOpts: {
            plugins: ["typescript", "jsx"],
          },
        },
      },
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "no-undef": "off",
      "no-unused-vars": "off",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "no-restricted-syntax": [
        "error",
        {
          selector: "TSAnyKeyword",
          message: "No se permite any en el código nuevo.",
        },
      ],
    },
  },
  {
    files: ["apps/desktop/renderer/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: [
      "apps/desktop/main/**/*.ts",
      "apps/desktop/preload/**/*.ts",
      "apps/desktop/persistence/**/*.ts",
      "scripts/desktop/**/*.{cjs,mjs}",
      "tests/**/*.{cjs,ts}",
      "config/**/*.cjs",
    ],
    languageOptions: { globals: globals.node },
  },
];
