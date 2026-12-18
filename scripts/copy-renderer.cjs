const { copyFileSync } = require("node:fs");
const { join } = require("node:path");

for (const name of ["index.html", "styles.css"]) {
  copyFileSync(join("src", "renderer", name), join("dist", "renderer", name));
}
