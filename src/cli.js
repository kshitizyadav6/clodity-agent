#!/usr/bin/env node

import { run } from "./app.js";

run().catch((error) => {
  console.error(`clodity-agent: ${error.message}`);
  process.exitCode = 1;
});
