// Launch `next dev` with the project root as cwd regardless of where the launcher started us.
const { spawn } = require("node:child_process");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
process.chdir(root);
const next = path.join(root, "node_modules", "next", "dist", "bin", "next");
const child = spawn(process.execPath, [next, "dev", "-p", process.env.PORT || "3000"], { stdio: "inherit", cwd: root });
child.on("exit", (code) => process.exit(code ?? 0));
