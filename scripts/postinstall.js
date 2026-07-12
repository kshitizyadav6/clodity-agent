// Clodity needs Node 20.6+ for unflagged import.meta.resolve (#15); fail
// the install with a reason instead of failing at first launch.
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 20 || (major === 20 && minor < 6)) {
  console.error(
    `clodity requires Node 20.6 or newer (import.meta.resolve); found ${process.versions.node}.`,
  );
  process.exit(1);
}

const { ensurePtyHelperExecutable } = await import("../src/pty-setup.js");
await ensurePtyHelperExecutable();
