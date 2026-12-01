import { defineConfig } from "tsup";

export default defineConfig({
    entry: ["src/server.ts"],

    format: ["esm"], // ESM only ("type": "module" & Prisma import.meta.url)

    target: "esnext",

    outDir: "dist",

    clean: true,

    bundle: true,

    splitting: false,

    sourcemap: true,

    // Add this banner to shim require() for CJS dependencies

    banner: {
        js: `

   import { createRequire } from 'module';

   const require = createRequire(import.meta.url);

  `,
    },
});