import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const yml = readFileSync(new URL("../../.github/workflows/deploy-article.yml", import.meta.url), "utf8");

test("ships only the article directory", () => {
  assert.ok(yml.includes('article/ "$VPS_USER@$VPS_HOST:$VPS_DEPLOY_PATH/article/"'));
  for (const line of yml.split("\n")) {
    if (line.includes("rsync")) {
      assert.ok(!line.includes("index.html"), line);
    }
  }
});

test("keeps the build tooling and the test fixtures off the web root", () => {
  assert.ok(yml.includes("--exclude '/tools/'"), "tools/ 不能发到公网");
  assert.ok(yml.includes("--exclude '/tests/'"), "tests/ 不能发到公网");
});

test("reuses the existing secrets and environment variables", () => {
  for (const k of ["DEPLOY_SSH_KEY", "SSH_KNOWN_HOSTS", "VPS_HOST", "VPS_USER", "VPS_DEPLOY_PATH"]) {
    assert.ok(yml.includes(k), k);
  }
  assert.ok(yml.includes("environment: tideenv"));
});

test("has its own concurrency group so it cannot race the server deploy", () => {
  assert.ok(yml.includes("group: tide-deploy-article"));
});

test("runs the tests before deploying", () => {
  assert.ok(yml.indexOf("node --test article/tests/*.test.mjs") < yml.indexOf("rsync"));
});

test("refuses to sync an empty article directory", () => {
  assert.ok(
    yml.includes("test -f article/index.html"),
    "--delete 遇上空的 article/ 会把线上的文章区清掉"
  );
});
