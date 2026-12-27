const crypto = require("node:crypto");

function formatStroops(value) {
  const amount = BigInt(value);
  const sign = amount < 0n ? "-" : "";
  const absolute = amount < 0n ? -amount : amount;
  const whole = absolute / 10_000_000n;
  const fraction = String(absolute % 10_000_000n).padStart(7, "0").replace(/0+$/, "");
  return `${sign}${whole}${fraction ? `.${fraction}` : ""}`;
}

function stableNotificationId(eventId, walletAddress) {
  const bytes = crypto.createHash("sha256")
    .update(`${eventId}:${walletAddress}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

class NotificationService {
  constructor(store, provider = undefined) {
    this.store = store;
    if (provider !== undefined) {
      this.provider = provider;
    } else if (process.env.GTPOT_NOTIFICATION_WEBHOOK_URL) {
      this.provider = {
        async send(notification) {
          const headers = { "Content-Type":"application/json" };
          if (process.env.GTPOT_NOTIFICATION_API_KEY) {
            headers.Authorization = `Bearer ${process.env.GTPOT_NOTIFICATION_API_KEY}`;
          }
          const response = await fetch(process.env.GTPOT_NOTIFICATION_WEBHOOK_URL, {
            method:"POST",
            headers,
            body:JSON.stringify(notification)
          });
          if (!response.ok) throw new Error(`Notification provider returned ${response.status}`);
          return { status:"delivered" };
        }
      };
    } else {
      this.provider = null;
    }
  }

  async notify(walletAddress, kind, title, body, id = crypto.randomUUID()) {
    const notification = {
      id,
      walletAddress,
      kind,
      title,
      body
    };
    if (typeof this.store.enqueueNotification === "function") {
      await this.store.enqueueNotification(notification);
    }
    if (typeof this.store.recordNotification === "function") {
      await this.store.recordNotification(notification);
    }
    return notification;
  }

  async processIndexedEvents(events) {
    if (typeof this.store.listIndexerWalletAddresses !== "function") {
      return { events:events.length, generated:0, skipped:true };
    }
    const trackedWallets = new Set(await this.store.listIndexerWalletAddresses());
    let generated = 0;
    for (const event of events) {
      const topic = Array.isArray(event.topic) ? event.topic : [];
      if (topic[0]?.symbol !== "transfer" || topic[3]?.string !== "native") continue;
      const from = topic[1]?.address;
      const to = topic[2]?.address;
      const amount = event.value?.i128;
      if (!event.eventId || !event.txHash || !from || !to ||
          typeof amount !== "string" || !/^\d+$/.test(amount) || BigInt(amount) <= 0n) continue;
      const value = formatStroops(amount);
      for (const [walletAddress, direction] of [[from, "sent"], [to, "received"]]) {
        if (!trackedWallets.has(walletAddress)) continue;
        await this.notify(
          walletAddress,
          "indexed_xlm_transfer",
          `XLM transfer ${direction}`,
          `A ${value} XLM Testnet transfer was recorded in transaction ${event.txHash}.`,
          stableNotificationId(event.eventId, walletAddress)
        );
        generated++;
      }
    }
    return { events:events.length, generated };
  }

  async processOne(limit = 20) {
    if (typeof this.store.listPendingNotifications !== "function") return { processed:0 };
    if (!this.provider) {
      return { processed:0, skipped:true, reason:"provider_not_configured" };
    }
    const pending = await this.store.listPendingNotifications(limit);
    let processed = 0;
    for (const notification of pending) {
      try {
        await this.provider.send(notification);
        if (typeof this.store.updateNotificationOutbox === "function") {
          await this.store.updateNotificationOutbox(notification.id, { status:"sent" });
        }
        processed++;
      } catch (error) {
        if (typeof this.store.updateNotificationOutbox === "function") {
          await this.store.updateNotificationOutbox(notification.id, {
            status:"pending",
            attempts:(notification.attempts || 0) + 1,
            lastError:String(error.message || error)
          });
        }
      }
    }
    return { processed };
  }
}

module.exports = { NotificationService };
