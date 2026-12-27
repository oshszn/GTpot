const assert = require("node:assert/strict");
const test = require("node:test");
const {
  partitionPotRecords,
  uniquePotRecords,
  CONTRIBUTION_FREQUENCIES,
  formatXlm,
  membershipProgress,
  fundingProgress,
  nextScheduleDate
} = require("../pot-utils");

test("duplicate metadata for one Pot ID is shown once and verified state wins", () => {
  const pending = { pot_id:"POT-A0000001", name:"Circle", on_chain:false };
  const confirmed = { potId:"POT-A0000001", name:"Circle", onChain:true };
  const result = uniquePotRecords([pending, confirmed, pending]);

  assert.deepEqual(result, [confirmed]);
});

test("different on-chain Pot IDs with identical details remain separate", () => {
  const first = { pot_id:"POT-A0000001", name:"Circle", on_chain:true };
  const second = { potId:"POT-A0000002", name:"Circle", onChain:true };

  assert.deepEqual(uniquePotRecords([first, second]), [first, second]);
  assert.deepEqual(uniquePotRecords([first, second]), [first, second]);
});

test("records without a stable Pot ID are not rendered as pots", () => {
  assert.deepEqual(uniquePotRecords([{ name:"Unidentified" }]), []);
});

test("unconfirmed metadata stays separate from verified pot cards", () => {
  const confirmed = { potId:"POT-A0000001", name:"Circle", onChain:true };
  const unconfirmed = { potId:"POT-A0000002", name:"Circle", onChain:false };
  const result = partitionPotRecords([confirmed, unconfirmed, unconfirmed]);

  assert.deepEqual(result.confirmed, [confirmed]);
  assert.deepEqual(result.unconfirmed, [unconfirmed]);
});

test("member progress covers empty, partial and full membership without counting invitations", () => {
  assert.deepEqual(membershipProgress(0, 3), { current:0, total:3, percent:0 });
  assert.deepEqual(membershipProgress(2, 3), { current:2, total:3, percent:66.66 });
  assert.deepEqual(membershipProgress(3, 3), { current:3, total:3, percent:100 });
  assert.equal(membershipProgress(1, 0), null);
});

test("funding progress uses exact stroops for empty, partial and fully funded rounds", () => {
  assert.deepEqual(fundingProgress(0, "10000000", 3), {
    contributed:"0", target:"30000000", remaining:"30000000", percent:0
  });
  assert.deepEqual(fundingProgress(2, "10000001", 3), {
    contributed:"20000002", target:"30000003", remaining:"10000001", percent:66.66
  });
  assert.deepEqual(fundingProgress(3, "10000000", 3), {
    contributed:"30000000", target:"30000000", remaining:"0", percent:100
  });
  assert.equal(formatXlm("10000001"), "1.0000001 XLM");
  assert.equal(formatXlm("9223372036854775807"), "922337203685.4775807 XLM");
});

test("supported schedule intervals calculate exact daily and calendar-month dates", () => {
  assert.deepEqual(Object.keys(CONTRIBUTION_FREQUENCIES), ["3d", "7d", "14d", "21d", "1m"]);
  assert.equal(nextScheduleDate("2026-01-01T12:00:00.000Z", "3d"), "2026-01-04T12:00:00.000Z");
  assert.equal(nextScheduleDate("2026-01-01T12:00:00.000Z", "7d"), "2026-01-08T12:00:00.000Z");
  assert.equal(nextScheduleDate("2026-01-01T12:00:00.000Z", "14d"), "2026-01-15T12:00:00.000Z");
  assert.equal(nextScheduleDate("2026-01-01T12:00:00.000Z", "21d"), "2026-01-22T12:00:00.000Z");
  assert.equal(nextScheduleDate("2026-01-31T12:00:00.000Z", "1m"), "2026-02-28T12:00:00.000Z");
  assert.equal(nextScheduleDate(null, "7d"), null);
  assert.equal(nextScheduleDate("2026-01-01T12:00:00.000Z", "unknown"), null);
  assert.equal(nextScheduleDate("2026-01-01T12:00:00.000Z", "toString"), null);
});
