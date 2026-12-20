const { copyFileSync, mkdirSync } = require("node:fs");
const { join } = require("node:path");

const out = join("dist", "renderer");
mkdirSync(join(out, "fonts"), { recursive: true });
for (const name of ["index.html", "styles.css"]) {
  copyFileSync(join("src", "renderer", name), join(out, name));
}
copyFileSync(join("assets", "logo.png"), join(out, "logo.png"));

// Self-hosted, OFL-licensed variable faces from @fontsource (dev dependencies; only the woff2 files ship).
const fonts = {
  "@fontsource-variable/bricolage-grotesque": [
    "bricolage-grotesque-latin-standard-normal.woff2",
    "bricolage-grotesque-latin-ext-standard-normal.woff2",
  ],
  "@fontsource-variable/spline-sans-mono": ["spline-sans-mono-latin-wght-normal.woff2", "spline-sans-mono-latin-ext-wght-normal.woff2"],
};
for (const [pkg, files] of Object.entries(fonts)) {
  for (const file of files) {
    copyFileSync(join("node_modules", pkg, "files", file), join(out, "fonts", file));
  }
}
