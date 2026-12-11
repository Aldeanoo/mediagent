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
  globalIgnores([".next/**", ".screenshots/**", "out/**", "build/**", "next-env.d.ts"]),
  {
    rules: {
      "no-debugger": "error",
      "no-unreachable": "error",
      // Existing effects set loading state while starting external requests.
      "react-hooks/set-state-in-effect": "warn",
    },
  },
]);
