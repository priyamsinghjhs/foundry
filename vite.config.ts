import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));

function devIndex(): Plugin {
  return {
    name: "dev-index",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = req.url ?? "";
        if (url === "/" || url.startsWith("/?")) req.url = `/dev.html${url.slice(1)}`;
        else if (url === "/index.html" || url.startsWith("/index.html?")) {
          req.url = `/dev.html${url.slice("/index.html".length)}`;
        }
        next();
      });
    },
  };
}

function publishRoot(): Plugin {
  return {
    name: "publish-root",
    apply: "build",
    closeBundle() {
      const htmlPath = fileURLToPath(new URL("./dist/dev.html", import.meta.url));
      const html = readFileSync(htmlPath, "utf8").replaceAll("./dev.html", "./index.html");
      writeFileSync(fileURLToPath(new URL("./index.html", import.meta.url)), html);
      const assets = fileURLToPath(new URL("./assets", import.meta.url));
      rmSync(assets, { recursive: true, force: true });
      mkdirSync(assets, { recursive: true });
      cpSync(fileURLToPath(new URL("./dist/assets", import.meta.url)), assets, { recursive: true });
      writeFileSync(fileURLToPath(new URL("./.nojekyll", import.meta.url)), "");
    },
  };
}

export default defineConfig({
  root,
  base: "./",
  plugins: [react(), tailwindcss(), devIndex(), publishRoot()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: fileURLToPath(new URL("./dev.html", import.meta.url)),
    },
  },
});
