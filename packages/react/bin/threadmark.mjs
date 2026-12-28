#!/usr/bin/env node
import { main } from "../dist/cli.js";

const args = process.argv.slice(2);
process.exitCode = await main(args);
// A preview stopped early can leave Vite's cancelled work open, which would keep the command running.
if (args[0] === "components" && args[1] === "preview") process.exit();
