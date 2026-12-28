const test = require("node:test");
const assert = require("node:assert/strict");
const { pruneExpiredAuthRecords, pushExpiry } = require("../storage");

test("file-store auth cleanup processes at most 100 expiry entries without enumerating records", () => {
  const now = Date.now();
  const target = Object.create(null);
  const expiryQueue = [];
  let deletes = 0;

  for (let index = 0; index < 300; index++) {
    const key = `challenge-${index}`;
    const expiresAt = index < 150 ? now - index - 1 : now + index - 149;
    target[key] = { expiresAt };
    pushExpiry(expiryQueue, { key, expiresAt });
  }

  const records = new Proxy(target, {
    ownKeys() {
      throw new Error("Cleanup must not enumerate the records map.");
    },
    deleteProperty(object, key) {
      deletes++;
      return Reflect.deleteProperty(object, key);
    }
  });

  assert.equal(pruneExpiredAuthRecords(records, expiryQueue, now), 100);
  assert.equal(deletes, 100);
  assert.equal(expiryQueue.length, 200);
  assert.equal(Object.keys(target).length, 200);

  assert.equal(pruneExpiredAuthRecords(records, expiryQueue, now), 50);
  assert.equal(pruneExpiredAuthRecords(records, expiryQueue, now), 0);
  assert.equal(expiryQueue.length, 150);
  assert.equal(Object.keys(target).length, 150);
  assert.equal(Object.keys(target).some(key => target[key].expiresAt <= now), false);
});

test("file-store auth cleanup keeps a record whose expiration was refreshed", () => {
  const now = Date.now();
  const target = {
    client: { expiresAt:now + 1000 }
  };
  const expiryQueue = [{ key:"client", expiresAt:now - 1 }];

  assert.equal(pruneExpiredAuthRecords(target, expiryQueue, now), 0);
  assert.equal(target.client.expiresAt, now + 1000);
  assert.equal(expiryQueue.length, 0);
});
