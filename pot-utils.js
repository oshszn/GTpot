(function(root) {
  function isOnChain(pot) {
    return pot?.onChain === true || pot?.on_chain === true;
  }

  function uniquePotRecords(pots) {
    const records = new Map();
    for (const pot of Array.isArray(pots) ? pots : []) {
      const id = pot?.potId || pot?.pot_id;
      if (typeof id !== "string" || !id) continue;
      const existing = records.get(id);
      if (!existing || (!isOnChain(existing) && isOnChain(pot))) records.set(id, pot);
    }
    return [...records.values()];
  }

  function partitionPotRecords(pots) {
    const records = uniquePotRecords(pots);
    return {
      confirmed:records.filter(isOnChain),
      unconfirmed:records.filter(pot => !isOnChain(pot))
    };
  }

  const CONTRIBUTION_FREQUENCIES = Object.freeze({
    "3d":"Every 3 days",
    "7d":"Every 7 days",
    "14d":"Every 14 days",
    "21d":"Every 21 days",
    "1m":"Every month"
  });

  function isContributionFrequency(value) {
    return typeof value === "string" &&
      Object.prototype.hasOwnProperty.call(CONTRIBUTION_FREQUENCIES, value);
  }

  function formatXlm(stroops) {
    const raw = String(stroops);
    if (!/^-?\d+$/.test(raw)) return raw;
    const value = BigInt(raw);
    const negative = value < 0n;
    const absolute = negative ? -value : value;
    const whole = absolute / 10_000_000n;
    const fraction = String(absolute % 10_000_000n).padStart(7, "0").replace(/0+$/, "");
    return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""} XLM`;
  }

  function percentage(value, target) {
    try {
      const current = BigInt(String(value));
      const total = BigInt(String(target));
      if (current < 0n || total <= 0n) return null;
      if (current >= total) return 100;
      return Number((current * 10_000n) / total) / 100;
    } catch (_) {
      return null;
    }
  }

  function membershipProgress(activeCount, targetCount) {
    const current = Number(activeCount);
    const total = Number(targetCount);
    if (!Number.isSafeInteger(current) || !Number.isSafeInteger(total) ||
        current < 0 || total <= 0) return null;
    return { current:Math.min(current, total), total, percent:percentage(current, total) };
  }

  function fundingProgress(contributionCount, fixedContribution, activeCount) {
    try {
      const count = BigInt(String(contributionCount));
      const fixed = BigInt(String(fixedContribution));
      const members = BigInt(String(activeCount));
      if (count < 0n || fixed <= 0n || members <= 0n) return null;
      const target = fixed * members;
      const contributed = fixed * count;
      const remaining = contributed >= target ? 0n : target - contributed;
      return {
        contributed:String(contributed),
        target:String(target),
        remaining:String(remaining),
        percent:percentage(contributed, target)
      };
    } catch (_) {
      return null;
    }
  }

  function nextScheduleDate(anchorAt, frequency) {
    if (!isContributionFrequency(frequency) || anchorAt == null || anchorAt === "") return null;
    const date = new Date(anchorAt);
    if (!Number.isFinite(date.getTime())) return null;
    const days = { "3d":3, "7d":7, "14d":14, "21d":21 }[frequency];
    if (days) {
      date.setUTCDate(date.getUTCDate() + days);
      return date.toISOString();
    }
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + 1);
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(day, lastDay));
    return date.toISOString();
  }

  const api = {
    uniquePotRecords,
    partitionPotRecords,
    CONTRIBUTION_FREQUENCIES,
    isContributionFrequency,
    formatXlm,
    membershipProgress,
    fundingProgress,
    nextScheduleDate
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GTpotPotUtils = api;
})(globalThis);
