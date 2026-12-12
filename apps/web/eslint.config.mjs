import { realpathSync } from "node:fs";
import { createRequire } from "node:module";

// Resolve the Next presets from the same isolated npm exec install as ESLint.
const requireFromEslint = createRequire(realpathSync(process.argv[1]));
const { defineConfig, globalIgnores } = requireFromEslint("eslint/config");
const nextVitals = requireFromEslint("eslint-config-next/core-web-vitals");
const nextTypeScript = requireFromEslint("eslint-config-next/typescript");

export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  globalIgnores([".next/**", ".next-e2e*/**", ".screenshots/**", "out/**", "build/**", "next-env.d.ts"]),
  {
    rules: {
      "no-debugger": "error",
      "no-unreachable": "error",
      // Existing effects set loading state while starting external requests.
      "react-hooks/set-state-in-effect": "warn",
      // Allow `_`-prefixed names for values that are intentionally discarded.
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },
  {
    // Studio media come from short-lived signed URLs, blob: previews and the local
    // worker; next/image cannot optimise them, so plain <img> is intentional here.
    files: ["components/studio/**"],
    rules: { "@next/next/no-img-element": "off" },
  },
]);
