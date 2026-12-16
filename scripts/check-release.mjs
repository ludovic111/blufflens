import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
async function walk(root) {
  for (const file of await readdir(root, { withFileTypes: true })) {
    const path = join(root, file.name);
    assert.ok(!file.isSymbolicLink());
    if (file.isDirectory()) {
      await walk(path);
      continue;
    }
    assert.doesNotMatch(file.name, /^\.|\.(pem|key|mov|webm|mp4|log|env)$/i);
    if (/\.(png|icns|wasm|woff2|task)$/.test(path)) continue;
    const data = await readFile(path, "utf8");
    assert.ok(
      !/(?:sk-[a-zA-Z0-9_-]{30,}|AIza[\w-]{35}|gh[pousr]_[a-zA-Z0-9]{28,}|-----BEGIN .*PRIVATE KEY-----|\/(?:Users|home)\/[^/\s]+\/)/.test(
        data,
      ),
      "Check " + path,
    );
  }
}
await walk("release/Blufflens");
console.log("Release files checked");
