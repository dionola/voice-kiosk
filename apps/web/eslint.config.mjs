import path from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const compat = new FlatCompat({ baseDirectory: dirname });

const config = [
  { ignores: [".next/**", "out/**", "coverage/**", "next-env.d.ts", "test/**"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      complexity: ["error", 5],
      "max-lines-per-function": [
        "error",
        { max: 100, skipBlankLines: true, skipComments: true }
      ],
      "max-depth": ["error", 4],
      "max-params": ["error", 5]
    }
  }
];

export default config;
