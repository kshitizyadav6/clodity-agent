#!/usr/bin/env node

import { run } from "./app.js";
import { installProcessGuards, teardown } from "./teardown.js";

installProcessGuards();

try {
  await run();
} catch (error) {
  console.error(`clodity-agent: ${error.message}`);
  process.exitCode = 1;
}
await teardown("exit");
