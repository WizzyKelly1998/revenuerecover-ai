import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "scripts/*.cjs", "drizzle/**", ".data/**"]),
  {
    rules: {
      // Keep the DB client out of UI code: route handlers and components go through services.
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: "@/db/client", message: "Import the database only from src/services, src/lib, src/worker, scripts or tests." }],
        },
      ],
      // React Compiler heuristics. They flag the well-known "initialise local form state from
      // fetched data" pattern and imperative three.js frame updates; both are intentional here.
      // Kept as warnings so new occurrences are still visible in review.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/immutability": "warn",
    },
  },
  {
    files: ["src/services/**", "src/lib/**", "src/worker/**", "src/db/**", "scripts/**", "src/tests/**", "src/app/api/**", "src/instrumentation.ts"],
    rules: { "no-restricted-imports": "off" },
  },
]);

export default eslintConfig;
