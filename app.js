const app = document.getElementById("app");

const state = {
  wallet: null,
  moreOpen: false,
  mobileOpen: false,
  profileOpen: false,
};

const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
const logoBlack = "/uploads/public/gtpot-logo-black.svg";
const logoWhite = "/uploads/public/gtpot-logo-white.svg";
const SETUP_COMMAND = "Read grouptrustpot.xyz/pot.md and set me up with GTpot";
let commandTypingTimer = null;

function esc(value = "") {
  return String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[c]));
}

function closeInfoPopovers() {
  document.querySelectorAll(".info-description:not([hidden])").forEach(panel => {
    panel.hidden = true;
    document.querySelector(`[aria-controls="${panel.id}"]`)?.setAttribute("aria-expanded", "false");
  });
}

function route() {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  window.scrollTo({ top: 0, behavior: "auto" });
  if (path === "/") renderHome();
  else if (path === "/pots") renderPots();
  else if (path === "/pots/create") renderCreate();
  else if (path === "/pots/join") renderJoin();
  else if (path.startsWith("/pots/") && path !== "/pots/create" && path !== "/pots/join") renderPot(path.split("/").pop());
  else if (path === "/transactions") renderTransactionHistory();
  else if (path === "/notifications") renderNotifications();
  else if (path === "/learn") renderLearn();
  else if (path === "/terms") renderTerms();
  else if (path === "/privacy") renderPrivacy();
  else if (path === "/risk-disclosure") renderRiskDisclosure();
  else if (path === "/cookies") renderCookiePolicy();
  else renderNotFound();
}

function navigate(path) {
  state.moreOpen = false;
  state.mobileOpen = false;
  state.profileOpen = false;
  history.pushState({}, "", path);
  fetch("/api/me", { credentials:"include" })
    .then(response => response.ok ? response.json() : null)
    .then(session => {
      state.wallet = session?.authenticated ? session.address : null;
    })
    .finally(route);
}

document.addEventListener("click", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;

  const modal = document.querySelector("#walletModal");
  if (modal && !modal.hidden && target === modal) closeWalletModal();

  if (state.moreOpen && !target.closest(".more-wrap")) {
    state.moreOpen = false;
    document.querySelector(".more-wrap")?.classList.remove("open");
    document.querySelector('[data-action="more"]')?.setAttribute("aria-expanded", "false");
  }

  if (state.profileOpen && !target.closest(".nav-actions")) {
    state.profileOpen = false;
    const popup = document.querySelector("#profilePopup");
    if (popup) popup.hidden = true;
    document.querySelectorAll('[data-action="profile"]').forEach(button => button.setAttribute("aria-expanded", "false"));
  }

  if (state.mobileOpen && !target.closest(".nav")) {
    state.mobileOpen = false;
    document.querySelector(".topbar")?.classList.remove("menu-open");
    document.querySelector('[data-action="mobile"]')?.setAttribute("aria-expanded", "false");
    document.querySelector('[data-action="mobile"]')?.setAttribute("aria-label", "Open navigation");
  }

  if (!target.closest(".info-wrap")) closeInfoPopovers();

  const link = event.target.closest("[data-link]");
  if (link) {
    event.preventDefault();
    navigate(link.dataset.link);
  }
});
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  closeInfoPopovers();
  const modal = document.querySelector("#walletModal");
  if (modal && !modal.hidden) {
    closeWalletModal();
    return;
  }
  state.moreOpen = false;
  state.profileOpen = false;
  state.mobileOpen = false;
  document.querySelector(".more-wrap")?.classList.remove("open");
  document.querySelector('[data-action="more"]')?.setAttribute("aria-expanded", "false");
  const popup = document.querySelector("#profilePopup");
  if (popup) popup.hidden = true;
  document.querySelectorAll('[data-action="profile"]').forEach(button => button.setAttribute("aria-expanded", "false"));
  document.querySelector(".topbar")?.classList.remove("menu-open");
  document.querySelector('[data-action="mobile"]')?.setAttribute("aria-expanded", "false");
  document.querySelector('[data-action="mobile"]')?.setAttribute("aria-label", "Open navigation");
});
window.addEventListener("popstate", route);

async function prepareSignAndSubmit(method, args, potId = null) {
  if (!state.wallet) {
    throw new Error("Connect and authenticate your wallet before continuing.");
  }
  const kit = await getStellarKit();
  await assertWalletContext(kit, state.wallet);
  const prepareResponse = await fetch("/api/contracts/prepare", {
    method:"POST",
    credentials:"include",
    headers:{ "Content-Type":"application/json" },
    body:JSON.stringify({ method,args,potId,source:state.wallet })
  });
  if (!prepareResponse.ok) {
    const payload = await prepareResponse.json().catch(() => ({}));
    throw new Error(payload.error || "Couldn't prepare the contract transaction.");
  }
  const prepared = await prepareResponse.json();
  if (prepared.networkPassphrase !== TESTNET_PASSPHRASE) {
    throw new Error("The transaction is not configured for Stellar Testnet.");
  }
  await assertWalletContext(kit, state.wallet);
  const signed = await kit.signTransaction(prepared.xdr, {
    address:state.wallet,
    networkPassphrase:prepared.networkPassphrase
  });
  if (signed.signerAddress && signed.signerAddress !== state.wallet) {
    throw new Error("The wallet signed with a different account. Reconnect and try again.");
  }
  let submitted = { id:prepared.id, status:"UNRESOLVED", hash:null };
  try {
    const submitResponse = await fetch("/api/contracts/submit", {
      method:"POST",
      credentials:"include",
      headers:{ "Content-Type":"application/json" },
      body:JSON.stringify({ id:prepared.id, signedXdr:signed.signedTxXdr, potId })
    });
    const payload = await submitResponse.json().catch(() => ({}));
    if (submitResponse.ok) {
      submitted = { ...payload, id:prepared.id };
    } else if (submitResponse.status === 400 || submitResponse.status === 403) {
      throw new Error(payload.error || "The signed transaction was rejected before submission.");
    } else {
      submitted = {
        ...payload,
        id:prepared.id,
        status:"UNRESOLVED",
        message:"The submission response was unavailable. Check the saved transaction status; do not sign again."
      };
    }
  } catch (error) {
    if (error instanceof TypeError) {
      submitted.message = "The submission response was lost. Checking the saved transaction; do not sign again.";
    } else {
      throw error;
    }
  }
  return waitForTransactionConfirmation(prepared.id, method, submitted);
}

async function waitForTransactionConfirmation(id, method, initialResult) {
  const delays = [1000, 1500, 2500, 4000, 5000, 5000, 5000, 5000];
  let latest = initialResult;
  if (latest.status === "PREPARED" && !latest.hash) {
    return {
      ...latest,
      status:"UNRESOLVED",
      message:"No transaction hash is recorded. The network outcome is unknown; do not sign again."
    };
  }
  for (const delay of delays) {
    await new Promise(resolve => setTimeout(resolve, delay));
    try {
      const response = await fetch(`/api/contracts/transactions/${encodeURIComponent(id)}`, {
        credentials:"include"
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        return {
          ...latest,
          id,
          status:"UNRESOLVED",
          message:payload.error || "The saved transaction status is unavailable. Do not sign again."
        };
      }
      latest = { ...payload, id };
      if (latest.status === "FAILED") return latest;
      if (latest.status === "SUCCESS" &&
          (method !== "create_pot" || latest.potStateVerified === true)) return latest;
      if (latest.status === "PREPARED" && !latest.hash) {
        return {
          ...latest,
          status:"UNRESOLVED",
          message:"No network transaction hash is recorded. Do not sign again until the outcome is checked."
        };
      }
    } catch (error) {
      latest = {
        ...latest,
        id,
        status:"UNRESOLVED",
        message:`Confirmation check is temporarily unavailable: ${error.message}`
      };
    }
  }
  return {
    ...latest,
    id,
    status:"UNRESOLVED",
    message:latest.status === "SUCCESS" && method === "create_pot"
      ? "The transaction is confirmed, but contract state is not yet verified. Check again without signing another transaction."
      : "Confirmation is taking longer than expected. Check transaction history without signing another transaction."
  };
}

function showTransactionResult(label, result) {
  const status = String(result.status || "").toUpperCase();
  const detail = result.hash ? `: ${result.hash}` : "";
  if (status === "SUCCESS" && result.potStateVerified !== false) {
    toast(label === "Pot creation"
      ? `Transaction confirmed; pot created on Stellar Testnet${detail}`
      : `${label} confirmed on Stellar Testnet${detail}`);
  } else if (status === "SUCCESS" && result.potStateVerified === false) {
    toast(`${label} transaction is confirmed, but contract state is unavailable. ${result.contractReadError || "Check again without signing another transaction."}${detail}`);
  } else if (status === "FAILED") {
    toast(`${label} failed on Stellar Testnet. ${result.failureReason || "Review the confirmed transaction result."}`);
  } else if (status === "PENDING") {
    toast(`${label} is waiting for network confirmation${detail}`);
  } else if (status === "PREPARED") {
    toast(`${label} is prepared but not submitted. Check transaction history before continuing.`);
  } else {
    toast(result.message || `${label} confirmation is unresolved. Check transaction history without signing again${detail}`);
  }
}

function transactionMayHaveBeenBroadcast(transaction) {
  const status = String(transaction.status || "").toUpperCase();
  if (status === "SUCCESS" || status === "FAILED") return false;
  return Boolean(transaction.hash) ||
    ["SUBMITTING", "SUBMITTED", "PENDING", "UNRESOLVED"].includes(status);
}

function shortWalletAddress(address) {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

function walletGradient(address) {
  let hash = 0;
  for (const character of address) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  const firstHue = hash % 360;
  const secondHue = (firstHue + 90 + (hash >>> 8) % 70) % 360;
  return `linear-gradient(135deg, hsl(${firstHue} 72% 57%), hsl(${secondHue} 76% 42%))`;
}

function header() {
  const shortAddress = state.wallet ? shortWalletAddress(state.wallet) : "Connect Wallet";
  const profile = state.wallet
    ? `<button class="profile" style="background:${walletGradient(state.wallet)}" title="Wallet profile" aria-label="Wallet profile for ${esc(shortAddress)}" aria-haspopup="dialog" aria-expanded="${state.profileOpen}" data-action="profile"></button>`
    : "";
  const walletButton = `<button class="btn ${state.wallet ? "wallet-connected" : "wallet-connect"}" ${state.wallet ? 'data-action="profile" aria-haspopup="dialog" aria-expanded="' + state.profileOpen + '"' : 'data-action="connect"'}>${esc(shortAddress)}</button>`;
  const profilePopup = state.wallet ? `<div class="profile-popup" id="profilePopup" role="dialog" aria-label="Wallet profile" ${state.profileOpen ? "" : "hidden"}>
    <div class="profile-wallet">
      <span class="profile-avatar" style="background:${walletGradient(state.wallet)}" aria-hidden="true"></span>
      <div class="profile-wallet-details">
        <strong title="${esc(state.wallet)}">${esc(shortAddress)}</strong>
      </div>
    </div>
    <div class="profile-divider"></div>
    <a href="/transactions" data-link="/transactions">Transaction history</a>
    <a href="/notifications" data-link="/notifications">Notifications</a>
    <div class="profile-divider"></div>
    <button type="button" class="wallet-logout" data-action="reconnect"><span>Reconnect wallet</span></button>
    <button type="button" class="wallet-logout" data-action="switch-wallet"><span>Switch wallet</span></button>
    <button type="button" class="wallet-logout" data-action="logout"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5M15 12H3m9-8h6a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/></svg><span>Log out</span></button>
  </div>` : "";
  return `<header class="topbar ${state.mobileOpen ? "menu-open" : ""}">
    <div class="shell nav">
      <a class="brand" href="/" data-link="/"><img src="${logoWhite}" alt=""> <span>GTpot</span></a>
      <nav class="nav-links" aria-label="Primary">
        <a href="/" data-link="/">Home</a><a href="/pots" data-link="/pots">Pots</a><a href="/learn" data-link="/learn">Learn</a>
        <div class="more-wrap ${state.moreOpen ? "open" : ""}">
          <button data-action="more" aria-expanded="${state.moreOpen}" aria-haspopup="true">More <span class="chevron" aria-hidden="true"></span></button>
          <div class="more-menu">
            <a href="/learn#about" data-link="/learn#about">About</a>
            <a href="/learn#how-it-works" data-link="/learn#how-it-works">How It Works</a>
            <a href="/learn#faq" data-link="/learn#faq">FAQ</a>
            <a href="/learn#support" data-link="/learn#support">Support</a>
          </div>
        </div>
      </nav>
      <div class="nav-actions">
        ${walletButton}${profile}
        ${profilePopup}
      </div>
      <button class="mobile-toggle" data-action="mobile" aria-label="${state.mobileOpen ? "Close" : "Open"} navigation" aria-expanded="${state.mobileOpen}">☰</button>
      <nav class="mobile-menu" aria-label="Mobile">
        <a href="/" data-link="/">Home</a><a href="/pots" data-link="/pots">Pots</a><a href="/learn" data-link="/learn">Learn</a>
        <a href="/learn#about" data-link="/learn#about">About</a><a href="/learn#faq" data-link="/learn#faq">FAQ</a>
      </nav>
    </div>
  </header>`;
}

function footer() {
  return `<footer class="footer">
    <div class="shell">
      <div class="footer-grid">
        <div><a class="brand" href="/" data-link="/"><img src="${logoWhite}" alt=""> <span>GTpot</span></a><p>Group savings made simple.</p><p><a href="mailto:support@grouptrustpot.xyz">support@grouptrustpot.xyz</a></p></div>
        <div><h4>Product</h4><div class="footer-links"><a href="/pots" data-link="/pots">Pots</a><a href="/pots/create" data-link="/pots/create">Create Pot</a><a href="/pots/join" data-link="/pots/join">Join Pot</a></div></div>
        <div><h4>Learn</h4><div class="footer-links"><a href="/learn#how-it-works" data-link="/learn#how-it-works">How It Works</a><a href="/learn#contributions" data-link="/learn#contributions">Contributions</a><a href="/learn#payouts" data-link="/learn#payouts">Payouts</a></div></div>
        <div><h4>Resources</h4><div class="footer-links"><a href="/learn#faq" data-link="/learn#faq">FAQ</a><a href="/terms" data-link="/terms">Terms of Use</a><a href="/privacy" data-link="/privacy">Privacy Policy</a><a href="/risk-disclosure" data-link="/risk-disclosure">Risk Disclosure</a><a href="/cookies" data-link="/cookies">Cookie Policy</a></div></div>
      </div>
      <div class="footer-bottom"><span>© ${new Date().getFullYear()} GTpot</span></div>
    </div>
  </footer>`;
}

function bindGlobalActions() {
  document.querySelectorAll("[data-action]").forEach(el => el.addEventListener("click", actionHandler));
}

function actionHandler(event) {
  const action = event.currentTarget.dataset.action;
  if (action === "more") {
    state.moreOpen = !state.moreOpen;
    document.querySelector(".more-wrap")?.classList.toggle("open", state.moreOpen);
    event.currentTarget.setAttribute("aria-expanded", String(state.moreOpen));
  }
  if (action === "mobile") {
    state.mobileOpen = !state.mobileOpen;
    document.querySelector(".topbar")?.classList.toggle("menu-open", state.mobileOpen);
    event.currentTarget.setAttribute("aria-expanded", String(state.mobileOpen));
    event.currentTarget.setAttribute("aria-label", state.mobileOpen ? "Close navigation" : "Open navigation");
  }
  if (action === "connect") connectWallet();
  if (action === "reconnect") connectWallet();
  if (action === "close-wallet") closeWalletModal();
  if (action === "wallet-options") {
    const options = document.querySelector("#walletOptions");
    if (options) {
      options.hidden = !options.hidden;
      event.currentTarget.setAttribute("aria-expanded", String(!options.hidden));
    }
  }
  if (action === "disconnect") {
    logoutWallet();
  }
  if (action === "profile") {
    const popup = document.querySelector("#profilePopup");
    if (popup) {
      popup.hidden = !popup.hidden;
      state.profileOpen = !popup.hidden;
      document.querySelectorAll('[data-action="profile"]').forEach(button => button.setAttribute("aria-expanded", String(state.profileOpen)));
    }
  }
  if (action === "logout") logoutWallet();
  if (action === "switch-wallet") switchWallet();
  if (action === "demo-step") {
    document.querySelectorAll("[data-action='demo-step']").forEach(b => b.classList.toggle("active", b === event.currentTarget));
    document.querySelector(".demo-panel").innerHTML = demoContent(Number(event.currentTarget.dataset.step));
  }
  if (action === "toggle-info") {
    const button = event.currentTarget;
    const panel = document.getElementById(button.getAttribute("aria-controls"));
    if (!panel) return;
    const shouldOpen = panel.hidden;
    closeInfoPopovers();
    panel.hidden = !shouldOpen;
    button.setAttribute("aria-expanded", String(shouldOpen));
  }
  if (action === "copy") copyText(event.currentTarget.dataset.copy);
}

function connectWallet() {
  openWalletModal();
}

async function logoutWallet(message = "Logged out") {
  try {
    const response = await fetch("/api/auth/logout", { method:"POST", credentials:"include" });
    if (!response.ok) throw new Error("Logout request failed");
  } catch (_) {
    toast("Couldn't log out. Please try again.");
    return false;
  }
  if (stellarKit) await stellarKit.disconnect().catch(() => {});
  state.wallet = null;
  state.profileOpen = false;
  state.moreOpen = false;
  state.mobileOpen = false;
  toast(message);
  route();
  return true;
}

async function switchWallet() {
  if (walletRequestPending) return;
  if (await logoutWallet("Wallet disconnected. Select the account you want to use.")) {
    await openWalletModal();
  }
}

let stellarKit = null;
let stellarKitModules = null;
let walletRequestPending = false;

async function getStellarKit() {
  if (stellarKit) return stellarKit;
  if (!window.GTPotWalletKit) throw new Error("Wallet services could not be loaded.");
  const kit = window.GTPotWalletKit.init();
  stellarKitModules = kit.modules;
  stellarKit = kit.StellarWalletsKit;
  return stellarKit;
}

async function assertWalletContext(kit, expectedAddress) {
  const module = kit.selectedModule;
  if (!module) throw new Error("Select and connect your wallet again before continuing.");
  const [account, network] = await Promise.all([
    module.getAddress({ skipRequestAccess:true }),
    kit.getNetwork()
  ]);
  if (network?.networkPassphrase !== TESTNET_PASSPHRASE) {
    if (state.wallet) await logoutWallet("Wallet network changed. Reconnect on Stellar Testnet.");
    throw new Error("Switch your wallet to Stellar Testnet before continuing.");
  }
  if (!account?.address || account.address !== expectedAddress) {
    if (state.wallet) {
      await logoutWallet("Wallet account changed. Reconnect to authenticate the selected account.");
    }
    throw new Error("The selected wallet account changed. Reconnect and try again.");
  }
}

async function checkConnectedWalletContext() {
  if (!state.wallet || !stellarKit || walletRequestPending) return;
  try {
    await assertWalletContext(stellarKit, state.wallet);
  } catch (error) {
    if (state.wallet) toast(error.message || "Couldn't verify the connected wallet.");
  }
}

window.addEventListener("focus", checkConnectedWalletContext);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkConnectedWalletContext();
});

async function openWalletModal() {
  const modal = document.querySelector("#walletModal");
  if (!modal) return;
  state.walletModalTrigger = document.activeElement;
  modal.hidden = false;
  document.body.classList.add("modal-open");
  const status = document.querySelector("#walletModalStatus");
  status.classList.remove("error");
  status.textContent = "Detecting supported Stellar wallets…";
  try {
    await getStellarKit();
    const varial = stellarKitModules.find(module => module.productId === "varial");
    const available = varial ? await varial.isAvailable() : false;
    document.querySelector("#varialStatus").textContent = available ? "Detected" : "Not detected";
    if (varial?.productIcon) document.querySelector("#varialIcon").src = varial.productIcon;
    status.textContent = "";
    const optionOrder = ["albedo", "xbull", "lobstr"];
    document.querySelector("#walletOptions").innerHTML = optionOrder
      .map(id => stellarKitModules.find(module => module.productId === id))
      .filter(Boolean)
      .map(module => `<button type="button" data-wallet="${esc(module.productId)}"><span class="wallet-name">${module.productIcon ? `<img src="${esc(module.productIcon)}" alt="">` : ""}<span>${esc(module.productName)}</span></span></button>`)
      .join("");
    document.querySelector(".wallet-modal-close")?.focus();
  } catch (error) {
    status.classList.add("error");
    status.textContent = "Wallet services could not be loaded. Please try again.";
  }
}

function closeWalletModal() {
  const modal = document.querySelector("#walletModal");
  if (modal) modal.hidden = true;
  document.body.classList.remove("modal-open");
  state.walletModalTrigger?.focus?.();
}

function isWalletCancellation(error) {
  const message = error?.message || "";
  return error?.name === "EmptyError" || message === "no elements in sequence" || /closed|reject|cancel/i.test(message);
}

function bindWalletModal() {
  const modal = document.querySelector("#walletModal");
  if (!modal || modal.dataset.walletBound) return;
  modal.dataset.walletBound = "true";
  modal.addEventListener("click", event => {
    const button = event.target.closest("[data-wallet]");
    if (button) connectWalletProvider(button.dataset.wallet);
  });
}

async function connectWalletProvider(providerId) {
  if (walletRequestPending) return;
  walletRequestPending = true;
  const status = document.querySelector("#walletModalStatus");
  status.classList.remove("error");
  status.textContent = "Waiting for wallet confirmation…";
  let authenticated = false;
  let kit = null;
  const existingWallet = state.wallet;
  try {
    kit = await getStellarKit();
    const module = stellarKitModules.find(item => item.productId === providerId);
    if (!module) throw new Error("This wallet provider is not available.");
    const available = await module.isAvailable();
    if (!available) {
      status.classList.add("error");
      status.textContent = `${module.productName} wallet not found. Install it and try again.`;
      return;
    }
    kit.setNetwork(TESTNET_PASSPHRASE);
    kit.setWallet(providerId);
    const network = await kit.getNetwork();
    if (network?.networkPassphrase !== TESTNET_PASSPHRASE) {
      throw new Error("Switch your wallet to Stellar Testnet before connecting.");
    }
    const result = await kit.fetchAddress();
    if (!result?.address) throw new Error("No account address was returned.");
    await assertWalletContext(kit, existingWallet || result.address);
    if (existingWallet) {
      authenticated = true;
      closeWalletModal();
      toast("Wallet reconnected");
      route();
      return;
    }
    status.textContent = "Verify wallet ownership…";
    const challengeResponse = await fetch("/api/auth/challenge", {
      method:"POST",
      headers:{ "Content-Type":"application/json" },
      body:JSON.stringify({ address:result.address })
    });
    if (!challengeResponse.ok) throw new Error("Couldn't create authentication challenge.");
    const challenge = await challengeResponse.json();
    const signed = await kit.signTransaction(challenge.transaction, {
      address:result.address,
      networkPassphrase:challenge.networkPassphrase
    });
    if (signed.signerAddress && signed.signerAddress !== result.address) {
      throw new Error("The wallet signed with a different account.");
    }
    const verifyResponse = await fetch("/api/auth/verify", {
      method:"POST",
      headers:{ "Content-Type":"application/json" },
      credentials:"include",
      body:JSON.stringify({ address:result.address, signedTransaction:signed.signedTxXdr })
    });
    if (!verifyResponse.ok) throw new Error("Wallet ownership verification failed.");
    const verifiedSession = await verifyResponse.json();
    if (verifiedSession.address !== result.address) throw new Error("Wallet ownership verification failed.");
    await assertWalletContext(kit, result.address);
    authenticated = true;
    state.wallet = result.address;
    state.mobileOpen = false;
    state.moreOpen = false;
    closeWalletModal();
    toast("Wallet connected");
    route();
  } catch (error) {
    if (!authenticated) {
      await fetch("/api/auth/logout", { method:"POST", credentials:"include" }).catch(() => {});
      if (kit) await kit.disconnect().catch(() => {});
    }
    const cancelled = isWalletCancellation(error);
    status.classList.toggle("error", !cancelled);
    status.textContent = cancelled ? "Connection cancelled." : error.message || "Couldn't connect. Please try again.";
  } finally {
    walletRequestPending = false;
  }
}

function copyText(text) {
  if (!navigator.clipboard?.writeText) {
    toast("Copy unavailable");
    return;
  }
  navigator.clipboard.writeText(text).then(() => toast("Copied")).catch(() => toast("Copy unavailable"));
}

function infoHint(id, label, description) {
  return `<span class="info-wrap">
    <button class="info-button" type="button" data-action="toggle-info" aria-label="More information about ${esc(label)}" aria-expanded="false" aria-controls="${esc(id)}">
      <svg aria-hidden="true" viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.25"></circle><path d="M10 9v4m0-6h.01"></path></svg>
    </button>
    <span class="info-description" id="${esc(id)}" hidden>${esc(description)}</span>
  </span>`;
}

function toast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 3200);
}

function renderShell(content) {
  app.innerHTML = header() + content + footer() + walletModal();
  bindGlobalActions();
  bindWalletModal();
  if (location.hash) setTimeout(() => document.querySelector(location.hash)?.scrollIntoView(), 30);
}

function walletModal() {
  return `<div class="wallet-modal-backdrop" id="walletModal" hidden>
    <div class="wallet-modal" role="dialog" aria-modal="true" aria-labelledby="walletModalTitle">
      <div class="wallet-modal-header">
        <img src="${logoWhite}" alt="GTpot">
        <button class="wallet-modal-close" type="button" data-action="close-wallet" aria-label="Close wallet dialog">×</button>
      </div>
      <h2 id="walletModalTitle">Connect with GTpot</h2>
      <div id="walletModalStatus" class="wallet-modal-status" role="status"></div>
      <button class="wallet-primary" type="button" data-wallet="varial">
        <span class="wallet-name"><img id="varialIcon" alt="" src=""><span>Varial (formerly Freighter)</span></span><small id="varialStatus"></small>
      </button>
      <button class="wallet-options-toggle" type="button" data-action="wallet-options">More wallet options <span class="chevron" aria-hidden="true"></span></button>
      <div class="wallet-options" id="walletOptions" hidden></div>
      <p class="wallet-modal-footer">By connecting your wallet and using GTpot you agree to our Terms of Service and Privacy Policy.</p>
    </div>
  </div>`;
}

function renderHome() {
  renderShell(`<main>
    <section class="hero">
      <div class="hero-art"></div>
      <div class="shell hero-inner">
        <h1>one better way<br>to save together.</h1>
        <p class="hero-desc">Group savings made simple with GTpot powered by Stellar</p>
        <div class="hero-actions">
          <a class="btn btn-primary" href="/pots/create" data-link="/pots/create">＋ Create Pot</a>
          <a class="btn btn-outline" href="/pots/join" data-link="/pots/join">Join Pot</a>
        </div>
        <div class="join-command">
          <span class="sr-only">${SETUP_COMMAND}</span>
          <button class="command-copy" type="button" data-action="copy" data-copy="${SETUP_COMMAND}" aria-label="Copy setup command" title="Copy setup command">
            <svg aria-hidden="true" viewBox="0 0 20 20"><rect x="7" y="7" width="10" height="10" rx="2"></rect><path d="M13 5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h1"></path></svg>
          </button>
          <span class="prompt" aria-hidden="true">&gt;</span>
          <span class="command-text" aria-hidden="true"><span class="command-measure">${SETUP_COMMAND}</span><span class="command-output" data-command-output></span></span>
        </div>
      </div>
    </section>
    <section class="section" id="how-it-works">
      <div class="shell how-layout">
        <div class="how-copy"><h2>One turn at a time.</h2></div>
        ${chatInterface()}
      </div>
    </section>
    ${statisticsSection()}
    ${faq(false)}
    <section class="final-cta"><div class="shell cta-inner"><div><h2>pot in. pay out.</h2><p>Create a savings pot of your own or join an existing circle.</p></div><div class="cta-actions"><a class="btn btn-light" href="/pots/create" data-link="/pots/create">＋ Create Pot</a><a class="btn btn-outline" href="/pots/join" data-link="/pots/join">Join Pot</a></div></div></section>
  </main>`);
  animateSetupCommand();
  document.querySelectorAll("[data-faq]").forEach(b => b.addEventListener("click", () => b.closest(".faq-item").classList.toggle("open")));
  bindGlobalActions();
  setupHowItWorksChat();
}

function animateSetupCommand() {
  const output = document.querySelector("[data-command-output]");
  if (!output) return;
  clearTimeout(commandTypingTimer);
  output.textContent = "";
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    output.textContent = SETUP_COMMAND;
    return;
  }
  let index = 0;
  const typeNextCharacter = () => {
    if (!output.isConnected) return;
    index += 1;
    output.textContent = SETUP_COMMAND.slice(0, index);
    if (index < SETUP_COMMAND.length) {
      commandTypingTimer = setTimeout(typeNextCharacter, 32);
    } else {
      commandTypingTimer = null;
    }
  };
  commandTypingTimer = setTimeout(typeNextCharacter, 32);
}

function chatInterface() {
  return `<div class="gtpot-chat" id="gtpotChat">
    <div class="chat-header">
      <div class="chat-avatar"><img src="${logoWhite}" alt=""></div>
      <div><strong>GTpot</strong></div>
    </div>
    <div class="chat-messages" aria-live="polite"></div>
    <a class="chat-learn btn btn-outline" href="/learn#how-it-works" data-link="/learn#how-it-works">Learn More ›</a>
  </div>`;
}

function statisticsSection() {
  return `<section class="statistics-section">
    <div class="shell">
      <h2>Built for clear turns.</h2>
      <p class="statistics-subtitle">Fixed contributions and sequential payouts keep every savings circle easy to follow.</p>
      <div class="statistics-grid">
        <div class="stat"><strong>XLM</strong><span>SUPPORTED ASSET</span><small>TESTNET MVP ASSET</small></div>
        <div class="stat"><strong>Fixed</strong><span>CONTRIBUTIONS</span><small>SAME AMOUNT EACH ROUND</small></div>
        <div class="stat"><strong>Sequential</strong><span>PAYOUT ORDER</span><small>CREATOR FIRST, THEN MEMBERS</small></div>
        <div class="stat"><strong>Manual</strong><span>ROUND CONTROL</span><small>NO AUTOMATIC PAYMENTS</small></div>
      </div>
    </div>
  </section>`;
}

function setupHowItWorksChat() {
  const chat = document.querySelector("#gtpotChat");
  if (!chat) return;
  const section = chat.closest("section");
  const messages = chat.querySelector(".chat-messages");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const conversation = [
    ["How does it work?", "Create a pot. Invite members. Contribute a fixed amount each round. The full pooled amount is paid to one member at a time until everyone has received their payout."],
    ["How do I create a pot?", "Set the contribution amount. Choose XLM. Define the number of members and payout order."],
    ["How do the others join?", "Share your Pot ID or invitation link with the people joining your savings circle."],
    ["When does everyone contribute?", "Each member contributes the agreed amount for the current round."],
    ["When does someone receive the payout?", "Once all contributions are received the creator can initiate the payout to the next member in the agreed order."],
    ["Why use GTpot?", "GTpot is designed around fixed contributions and a defined payout order."]
  ];
  let timer = null;
  let visible = false;
  let started = false;
  let index = 0;
  let phase = "user";

  function scrollMessages() {
    messages.scrollTo({ top: messages.scrollHeight, behavior: reduceMotion ? "auto" : "smooth" });
  }

  function addBubble(type, text, pairIndex) {
    if (messages.querySelector(`[data-pair="${pairIndex}"][data-type="${type}"]`)) return;
    const bubble = document.createElement("div");
    bubble.className = `chat-bubble ${type}`;
    bubble.dataset.pair = pairIndex;
    bubble.dataset.type = type;
    bubble.textContent = text;
    if (!reduceMotion) bubble.classList.add("entering");
    messages.appendChild(bubble);
    scrollMessages();
  }

  function addTyping(pairIndex) {
    if (messages.querySelector(".typing-indicator")) return;
    const typing = document.createElement("div");
    typing.className = "chat-bubble gtpot typing-indicator";
    typing.dataset.pair = pairIndex;
    typing.innerHTML = '<i></i><i></i><i></i>';
    messages.appendChild(typing);
    scrollMessages();
  }

  function removeTyping() {
    messages.querySelector(".typing-indicator")?.remove();
  }

  function schedule(delay) {
    clearTimeout(timer);
    timer = setTimeout(run, reduceMotion ? 0 : delay);
  }

  function finish() {}

  function run() {
    if (!visible || !started) return;
    if (reduceMotion) {
      messages.innerHTML = "";
      conversation.forEach(([user, gtpot], i) => {
        addBubble("user", user, i);
        addBubble("gtpot", gtpot, i);
      });
      finish();
      return;
    }

    if (phase === "user") {
      if (index >= conversation.length) {
        finish();
        return;
      }
      addBubble("user", conversation[index][0], index);
      phase = "typing";
      schedule(650);
      return;
    }
    if (phase === "typing") {
      addTyping(index);
      phase = "response";
      schedule(850);
      return;
    }
    if (phase === "response") {
      removeTyping();
      addBubble("gtpot", conversation[index][1], index);
      if (index === conversation.length - 1) {
        phase = "done";
        schedule(900);
      } else {
        index += 1;
        phase = "user";
        schedule(650);
      }
      return;
    }
    if (phase === "done") finish();
  }

  function start() {
    if (started) return;
    started = true;
    schedule(300);
  }

  const observer = new IntersectionObserver(entries => {
    const entry = entries[0];
    visible = entry.isIntersecting;
    if (visible) {
      if (!started) start();
      else schedule(250);
    } else {
      clearTimeout(timer);
    }
  }, { threshold: 0.35 });
  observer.observe(section);

  if (reduceMotion) {
    visible = true;
    start();
  }
}

function faq(full) {
  const items = [
    ["What is GTpot?", "GTpot is a Stellar Testnet platform for rotating group savings. It is designed around fixed XLM contributions and a sequential payout order."],
    ["How do I create or join a pot?", "Create a pot by entering its details. To join an existing pot, enter its Pot ID or invitation link."],
    ["How are payouts determined?", "Payout order is sequential, starting with the creator. The creator triggers a payout after all required contributions for the active round are confirmed."],
    ["What happens if a member doesn't contribute?", "The round remains incomplete until all required contributions are received. GTpot cannot guarantee future contributions."],
    ["Does GTpot offer interest or investment returns?", "No. GTpot is designed for rotating group savings and does not generate interest or investment returns."],
  ];
  return `<section class="section" id="faq"><div class="shell faq"><div><h2>Frequently Asked Questions</h2></div><div>${items.map(([q,a])=>`<div class="faq-item"><button data-faq>${esc(q)} <span>＋</span></button><p>${esc(a)}</p></div>`).join("")}${full ? "" : '<br><a class="btn btn-outline" href="/learn#faq" data-link="/learn#faq">View All FAQs ›</a>'}</div></div></section>`;
}

async function renderPots() {
  if (!state.wallet) {
    renderShell(`<main class="pots-sign-in"><div class="pots-sign-in-inner">
      <img class="pots-sign-in-logo" src="${logoWhite}" alt="GTpot">
      <p class="pots-sign-in-tagline">Group savings made simple</p>
      <button class="btn btn-primary pots-sign-in-button" data-action="connect">Sign in</button>
    </div></main>`);
    bindGlobalActions();
    return;
  }
  let pots = [];
  let loadError = null;
  try {
    const response = await fetch("/api/pots", { credentials:"include" });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || "Couldn't load your pots.");
    }
    const payload = await response.json();
    const potRecords = window.GTpotPotUtils.partitionPotRecords(payload.pots || []);
    pots = [...potRecords.confirmed, ...potRecords.unconfirmed].map(p => {
      const onChainState = p.onChainState || p.on_chain_state || null;
      const contribution = p.fixedContribution ?? p.fixed_contribution ??
        p.contributionAmount ?? p.contribution_amount;
      const onChain = p.onChain === true || p.on_chain === true;
      return {
        id:p.potId || p.pot_id,
        name:p.name,
        onChainState,
        onChainStateError:p.onChainStateError || p.on_chain_state_error || null,
        status:onChain ? p.status : "Creation not confirmed",
        amount:contribution == null ? "Not set" : formatXlm(contribution),
        onChain,
        contributionFrequency:p.contributionFrequency || p.contribution_frequency || null,
        scheduleAnchorRound:p.scheduleAnchorRound || p.schedule_anchor_round || null,
        scheduleAnchorAt:p.scheduleAnchorAt || p.schedule_anchor_at || null
      };
    });
  } catch (error) {
    loadError = error.message || "Couldn't load your pots.";
  }
  const confirmedPots = pots.filter(pot => pot.onChain);
  const unconfirmedPots = pots.filter(pot => !pot.onChain);
  const potList = confirmedPots.length
    ? `<div class="pot-grid">${confirmedPots.map(pot => potCard(pot)).join("")}</div>`
    : `<div class="notice"><strong>No confirmed on-chain pots</strong><p>Application metadata alone does not establish a pot on Stellar.</p></div>`;
  const unconfirmedList = unconfirmedPots.length
    ? `<section class="section" data-unconfirmed-records><h2>Unconfirmed application records</h2><p>These records have no verified on-chain pot state.</p><div class="history-list">${unconfirmedPots.map(pot => `<article class="notice history-item"><div><strong>${esc(pot.name)}</strong><p>Pot ID <code>${esc(pot.id)}</code> · Creation not confirmed</p></div><a class="btn btn-outline" href="/pots/${esc(pot.id)}" data-link="/pots/${esc(pot.id)}">Check record</a></article>`).join("")}</div></section>`
    : "";
  renderShell(`<main class="page"><div class="shell"><div class="page-heading"><div><h1>My Pots</h1><p>Application metadata; on-chain contract state remains authoritative.</p></div><div class="pot-actions"><a class="btn btn-primary" href="/pots/create" data-link="/pots/create">＋ Create Pot</a><a class="btn btn-outline" href="/pots/join" data-link="/pots/join">Join Pot</a></div></div><span class="prototype-label">XLM · Stellar Testnet</span><div class="tabs"><button class="active" type="button" data-pot-filter="all">All Pots</button><button type="button" data-pot-filter="active">Active</button><button type="button" data-pot-filter="completed">Completed</button></div>${loadError ? `<div class="notice error"><strong>Pots unavailable</strong><p>${esc(loadError)}</p></div>` : `${potList}${unconfirmedList}`}</div></main>`);
  document.querySelectorAll("[data-pot-filter]").forEach(button => {
    button.onclick = () => {
      document.querySelectorAll("[data-pot-filter]").forEach(tab => tab.classList.toggle("active", tab === button));
      const filter = button.dataset.potFilter;
      document.querySelectorAll("[data-pot-record]").forEach(card => {
        const completed = String(card.dataset.potStatus).toLowerCase() === "completed";
        card.hidden = filter === "active"
          ? completed
          : filter === "completed"
            ? !completed
            : false;
      });
      const unconfirmed = document.querySelector("[data-unconfirmed-records]");
      if (unconfirmed) unconfirmed.hidden = filter !== "all";
    };
  });
}

function demoPots() {
  try { return JSON.parse(localStorage.getItem("gtpot-demo-pots") || "[]"); } catch (_) { return []; }
}

function potCard(p) {
  const chain = p.onChainState;
  const activeCount = Number(chain?.active_count);
  const targetCount = Number(chain?.target_count);
  const membership = window.GTpotPotUtils.membershipProgress(activeCount, targetCount);
  const funding = window.GTpotPotUtils.fundingProgress(
    chain?.contribution_count,
    chain?.fixed_contribution,
    targetCount
  );
  const memberProgress = membership
    ? `<div class="pot-progress-group"><div class="pot-progress-label"><span>Members joined</span><strong>${membership.current} of ${membership.total} joined</strong></div><div class="progress" role="progressbar" aria-label="Members joined" aria-valuemin="0" aria-valuemax="${membership.total}" aria-valuenow="${membership.current}"><span style="width:${membership.percent}%"></span></div></div>`
    : `<p class="pot-card-meta">Membership progress unavailable</p>`;
  const fundingProgress = funding
    ? `<div class="pot-progress-group"><div class="pot-progress-label"><span>${esc(fundingProgressLabel(chain.lifecycle))}</span><strong>${esc(formatXlm(funding.contributed))} of ${esc(formatXlm(funding.target))}</strong></div><div class="progress" role="progressbar" aria-label="${esc(fundingProgressLabel(chain.lifecycle))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${funding.percent}"><span style="width:${funding.percent}%"></span></div><p class="pot-card-meta">${esc(formatXlm(funding.remaining))} remaining</p></div>`
    : `<p class="pot-card-meta">Funding progress unavailable</p>`;
  const frequencyMarkup = window.GTpotPotUtils.isContributionFrequency(p.contributionFrequency)
    ? `<dt>Schedule</dt><dd>${esc(window.GTpotPotUtils.CONTRIBUTION_FREQUENCIES[p.contributionFrequency])}</dd>`
    : "";
  const stateError = !chain
    ? `<p class="pot-card-meta">${esc(p.onChainStateError || "Live contract state is unavailable.")}</p>`
    : "";
  return `<article class="pot-card" data-pot-record data-on-chain="${p.onChain ? "true" : "false"}" data-pot-status="${esc(chain ? potLifecycleName(chain.lifecycle) : p.status || "")}"><h3>${esc(p.name)}</h3><p class="pot-card-meta">Pot ID <code>${esc(p.id)}</code></p><div class="pot-card-meta">${esc(chain ? potLifecycleName(chain.lifecycle) : p.status || "Contract state unavailable")}</div>${stateError}${memberProgress}${fundingProgress}<dl><dt>Contribution</dt><dd>${esc(p.amount)}</dd>${frequencyMarkup}</dl><a class="btn btn-outline" href="/pots/${esc(p.id)}" data-link="/pots/${esc(p.id)}">View Pot</a></article>`;
}

function formatXlm(stroops) {
  return window.GTpotPotUtils.formatXlm(stroops);
}

function displayChainValue(value, fallback = "Not observed") {
  if (value == null) return fallback;
  if (typeof value === "object") return value.name || fallback;
  return String(value);
}

function potLifecycleName(value) {
  const lifecycle = typeof value === "object" ? value?.name : value;
  const names = {
    1: "Awaiting members",
    2: "Ready to start",
    3: "Round active",
    4: "Ready for payout",
    5: "Round completed",
    6: "Completed",
    7: "Failure review",
    8: "Refund in progress",
    9: "Failed and refunded",
    10: "Burn refund in progress",
    11: "Burned",
    AwaitingMembers: "Awaiting members",
    Ready: "Ready to start",
    Collecting: "Round active",
    PayoutReady: "Ready for payout",
    BetweenRounds: "Round completed",
    FailureReview: "Failure review",
    RefundInProgress: "Refund in progress",
    FailedRefunded: "Failed and refunded",
    BurnRefundInProgress: "Burn refund in progress"
  };
  return names[lifecycle] || String(lifecycle || "");
}

function fundingProgressLabel(lifecycle) {
  const status = potLifecycleName(lifecycle);
  if (status === "Round active" || status === "Ready for payout" ||
      status === "Failure review" || status === "Refund in progress" ||
      status === "Burn refund in progress") return "Current round funding";
  if (status === "Completed") return "Final round funding";
  if (status === "Round completed") return "Last round funding";
  return "Next round funding";
}

function renderCreate() {
  const memberOptions = Array.from({ length: 8 }, (_, index) => {
    const count = index + 3;
    return `<option value="${count}"${count === 5 ? " selected" : ""}>${count} members</option>`;
  }).join("");
  const frequencyOptions = Object.entries(window.GTpotPotUtils.CONTRIBUTION_FREQUENCIES)
    .map(([value, label]) => `<option value="${value}"${value === "7d" ? " selected" : ""}>${label}</option>`)
    .join("");
  renderShell(`<main class="page"><div class="shell"><div class="page-heading"><div><span class="prototype-label">Stellar Testnet</span><h1>Create a pot</h1><p>Set up your savings circle and define the contribution amount.</p></div></div><div class="form-layout"><form class="form-card" id="createForm"><div class="field"><label for="potName">Pot name</label><input id="potName" name="potName" required maxlength="50" placeholder="Enter pot name"><small>Choose a name that helps members identify your pot.</small></div><div class="field"><label for="amount">Contribution amount (XLM)</label><input id="amount" name="amount" type="number" min="1" step="0.0000001" required placeholder="Enter amount"><small>The fixed amount each member contributes per round.</small></div><div class="field"><label for="members">Number of members</label><select id="members" name="members" required>${memberOptions}</select><small>Choose 3–10 members, including you as the pot creator.</small></div><div class="field"><label for="contributionFrequency">Contribution frequency</label><select id="contributionFrequency" name="contributionFrequency" required>${frequencyOptions}</select><small>This is a displayed group schedule only; contribution timing is not enforced by the contract.</small></div><div class="field"><label>Asset</label><input value="XLM" disabled></div><div class="notice"><strong>How your pot works</strong><ul><li>You are the first member and first payout recipient.</li><li>Other members receive payouts in the order they join.</li><li>All configured members must join before the first round begins.</li></ul></div><div id="createTransactionStatus" aria-live="polite"></div><br><button class="btn btn-primary" type="submit">Review & Create</button> <button class="btn btn-outline" type="button" data-action="cancel">Cancel</button></form><aside class="summary"><h3>Pot summary</h3><div class="summary-row"><span>Contribution</span><strong id="summaryAmount">— XLM</strong></div><div class="summary-row"><span>Members</span><strong id="summaryMembers">5</strong></div><div class="summary-row"><span>Rounds</span><strong id="summaryRounds">5</strong></div><div class="summary-row"><span>Payout / round</span><strong id="summaryPayout">— XLM</strong></div><div class="summary-row"><span>Contribution frequency</span><strong id="summaryFrequency">Every 7 days</strong></div><p><small>Calculations exclude applicable network fees. Contract limits and precision require verification.</small></p></aside></div></div></main>`);
  bindGlobalActions();
  const form = document.querySelector("#createForm");
  const submitButton = form.querySelector('button[type="submit"]');
  let creating = false;
  let draftPot = null;
  let draftInput = null;
  const update = () => {
    const amount = Number(form.amount.value || 0);
    const members = Number(form.members.value);
    const fixedStroops = Number.isFinite(amount) ? Math.round(amount * 10_000_000) : 0;
    document.querySelector("#summaryAmount").textContent = fixedStroops > 0 ? formatXlm(fixedStroops) : "— XLM";
    document.querySelector("#summaryMembers").textContent = members;
    document.querySelector("#summaryRounds").textContent = members;
    document.querySelector("#summaryPayout").textContent = fixedStroops > 0 ? formatXlm(fixedStroops * members) : "— XLM";
    document.querySelector("#summaryFrequency").textContent =
      window.GTpotPotUtils.CONTRIBUTION_FREQUENCIES[form.contributionFrequency.value] || "Not set";
  };
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  const checkPendingCreation = async () => {
    submitButton.disabled = true;
    submitButton.textContent = "Checking transaction status…";
    const statusContainer = document.querySelector("#createTransactionStatus");
    statusContainer.innerHTML = "";
    try {
      const response = await fetch("/api/transactions?limit=100", { credentials:"include" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Transaction status is unavailable.");
      const pending = (payload.transactions || []).find(transaction =>
        transaction.method === "create_pot" && transactionMayHaveBeenBroadcast(transaction));
      if (pending) {
        statusContainer.innerHTML =
          `<div class="notice error"><strong>Pot creation outcome unresolved</strong><p>Check <a href="/transactions" data-link="/transactions">transaction history</a> before creating another Pot.</p></div>`;
        submitButton.textContent = "Check transaction status";
        return;
      }
      submitButton.disabled = false;
      submitButton.textContent = "Review & Create";
    } catch (error) {
      statusContainer.innerHTML =
        `<div class="notice error"><strong>Transaction status unavailable</strong><p>${esc(error.message)} Retry after the connection recovers.</p><button class="btn btn-outline" id="retryCreateStatus" type="button">Retry status check</button></div>`;
      statusContainer.querySelector("#retryCreateStatus").onclick = checkPendingCreation;
      submitButton.textContent = "Status unavailable";
    }
  };
  if (state.wallet) checkPendingCreation();
  form.onsubmit = async event => {
    event.preventDefault();
    if (creating) return;
    if (!state.wallet) { toast("Connect and authenticate your wallet before creating a pot."); return; }
    creating = true;
    submitButton.disabled = true;
    submitButton.textContent = "Preparing transaction…";
    let keepLocked = false;
    try {
      const data = new FormData(form);
      const createInput = {
        name:data.get("potName"),
        targetCount:Number(data.get("members")),
        contributionAmount:Number(data.get("amount")),
        contributionFrequency:data.get("contributionFrequency")
      };
      if (!draftPot || JSON.stringify(createInput) !== JSON.stringify(draftInput)) {
        const response = await fetch("/api/pots", {
          method:"POST",
          credentials:"include",
          headers:{ "Content-Type":"application/json" },
          body:JSON.stringify(createInput)
        });
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload.error || "Couldn't create pot.");
        }
        const payload = await response.json();
        draftPot = payload.pot;
        draftInput = createInput;
      }
      const pot = draftPot;
      const potId = pot.potId || pot.pot_id;
      const fixedContribution = String(pot.fixedContribution ?? pot.fixed_contribution ??
        Math.round(Number(data.get("amount")) * 10_000_000));
      const result = await prepareSignAndSubmit("create_pot", [
        potId,
        pot.name,
        String(fixedContribution),
        Number(data.get("members")),
        state.wallet
      ], potId);
      showTransactionResult("Pot creation", result);
      if (String(result.status).toUpperCase() === "SUCCESS" && result.potStateVerified === true) {
        navigate(`/pots/${encodeURIComponent(potId)}`);
        return;
      }
      if (String(result.status || "").toUpperCase() !== "FAILED") {
        keepLocked = true;
        submitButton.textContent = "Check transaction status";
        document.querySelector("#createTransactionStatus").innerHTML =
          `<div class="notice error"><strong>Pot creation outcome unresolved</strong><p>Check <a href="/transactions" data-link="/transactions">transaction history</a> before creating or signing another Pot.</p></div>`;
      }
    } catch (error) {
      toast(error.message || "Couldn't prepare the pot transaction.");
    } finally {
      creating = false;
      if (!keepLocked) {
        submitButton.disabled = false;
        submitButton.textContent = "Review & Create";
      }
    }
  };
  document.querySelector('[data-action="cancel"]').onclick = () => navigate("/pots");
}

function parseJoinReference(value) {
  const text = String(value || "").trim();
  try {
    const url = new URL(text, location.origin);
    if (url.searchParams.has("potId")) {
      return {
        potId:url.searchParams.get("potId").trim(),
        invitee:url.searchParams.get("invitee")
      };
    }
  } catch (_) {}
  return { potId:text, invitee:null };
}

async function loadJoinPreview(potId, invitee) {
  const container = document.querySelector("#joinPotPreview");
  if (!container) return;
  if (!/^POT-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/.test(potId)) {
    container.innerHTML = "";
    return;
  }
  container.innerHTML = `<div class="notice"><strong>Resolving Pot details…</strong></div>`;
  try {
    const response = await fetch(`/api/pots/${encodeURIComponent(potId)}/preview`);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "Pot details are unavailable.");
    const pot = payload.pot || {};
    const onChain = payload.onChain || {};
    const invitedWallet = invitee
      ? `<p>Invitation wallet: <code>${esc(invitee)}</code>${state.wallet && state.wallet !== invitee ? " — switch to this wallet before joining." : ""}</p>`
      : "";
    container.innerHTML = `<article class="notice"><strong>${esc(pot.name || "Pot")}</strong><p>Pot ${esc(potId)} · ${esc(potLifecycleName(onChain.lifecycle))}</p><p>${esc(onChain.active_count)} of ${esc(pot.targetCount)} members · ${esc(formatXlm(pot.fixedContribution))} per round</p>${invitedWallet}<p>The selected wallet's invitation eligibility is checked by the contract when you join.</p></article>`;
  } catch (error) {
    container.innerHTML = `<div class="notice error"><strong>Pot details unavailable</strong><p>${esc(error.message || "Check the invitation link and try again.")}</p></div>`;
  }
}

function renderJoin() {
  const params = new URLSearchParams(location.search);
  const initialReference = parseJoinReference(location.href);
  const initialPotId = params.get("potId") || initialReference.potId;
  renderShell(`<main class="page"><div class="shell" style="max-width:720px"><div class="page-heading"><div><span class="prototype-label">Stellar Testnet</span><h1>Join a pot</h1><p>Enter a Pot ID or invitation link to join a savings circle.</p></div></div><div id="joinPotPreview"></div><form class="form-card" id="joinForm"><div class="field"><label for="joinId">Pot ID or invitation link</label><input id="joinId" name="joinId" required value="${esc(params.get("potId") ? location.href : initialPotId || "")}" placeholder="Enter Pot ID or invitation link"></div><div class="join-agreement"><strong>Required agreement</strong><label><input type="checkbox" id="termsAcceptance" name="termsAccepted"> I accept the <a href="/terms" target="_blank" rel="noopener">Terms of Use</a>.</label><label><input type="checkbox" id="riskAcceptance" name="riskAccepted"> I acknowledge the <a href="/risk-disclosure" target="_blank" rel="noopener">Risk Disclosure</a>.</label><p>Terms and Risk acknowledgement are required before joining. <a href="/privacy" target="_blank" rel="noopener">Review the Privacy Policy</a>.</p></div><button class="btn btn-primary" type="submit">Join Pot</button></form></div></main>`);
  const form = document.querySelector("#joinForm");
  const joinButton = form.querySelector('button[type="submit"]');
  let joining = false;
  const preview = () => {
    const reference = parseJoinReference(document.querySelector("#joinId").value);
    loadJoinPreview(reference.potId, reference.invitee || params.get("invitee"));
  };
  document.querySelector("#joinId").addEventListener("change", preview);
  if (initialPotId) loadJoinPreview(initialPotId, params.get("invitee") || initialReference.invitee);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (joining) return;
    const reference = parseJoinReference(new FormData(form).get("joinId"));
    const potId = reference.potId;
    const invitee = reference.invitee || params.get("invitee");
    if (!potId) return;
    const termsAccepted = document.querySelector("#termsAcceptance").checked;
    const riskAccepted = document.querySelector("#riskAcceptance").checked;
    if (!termsAccepted || !riskAccepted) {
      toast("Accept the Terms and acknowledge the Risk Disclosure to continue.");
      return;
    }
    if (!/^POT-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/.test(potId)) {
      toast("Enter a valid Pot ID in the form POT-XXXXXXXX.");
      return;
    }
    if (invitee && !/^G[A-Z2-7]{55}$/.test(invitee)) {
      toast("The invitation link contains an invalid wallet reference.");
      return;
    }
    if (!state.wallet) {
      openWalletModal();
      toast("Connect and authenticate your wallet before joining.");
      return;
    }
    if (invitee && invitee !== state.wallet) {
      toast("This invitation is addressed to a different wallet. Switch to the invited wallet before joining.");
      return;
    }
    joining = true;
    joinButton.disabled = true;
    joinButton.textContent = "Joining…";
    let keepLocked = false;
    try {
      const response = await fetch("/api/legal/accept", {
        method:"POST",
        credentials:"include",
        headers:{ "Content-Type":"application/json" },
        body:JSON.stringify({ potId, termsAccepted:true, riskAccepted:true })
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || "Acceptance could not be recorded.");
      }
      const submitted = await prepareSignAndSubmit("join_pot", [potId, state.wallet], potId);
      showTransactionResult("Pot join", submitted);
      const status = String(submitted.status || "").toUpperCase();
      if (status === "SUCCESS" && submitted.potStateVerified === true) {
        navigate(`/pots/${encodeURIComponent(potId)}`);
        return;
      }
      keepLocked = status !== "FAILED";
      if (keepLocked) {
        joinButton.textContent = "Check transaction status";
        const historyLink = document.createElement("a");
        historyLink.href = "/transactions";
        historyLink.dataset.link = "/transactions";
        historyLink.textContent = " View transaction history";
        joinButton.insertAdjacentElement("afterend", historyLink);
      }
    } catch (error) {
      toast(error.message || "Couldn't prepare the join transaction.");
    } finally {
      if (!keepLocked) {
        joining = false;
        joinButton.disabled = false;
        joinButton.textContent = "Join Pot";
      }
    }
  });
}

function bindPotActions(id, invitationStatuses = new Map()) {
  document.querySelectorAll("[data-pot-action]").forEach(button => {
    button.onclick = async () => {
      if (button.disabled || button.dataset.submitting === "true") return;
      if (!state.wallet) {
        openWalletModal();
        toast("Connect and authenticate your wallet before continuing.");
        return;
      }
      const field = name => document.querySelector(`[data-pot-input="${name}"]`)?.value.trim();
      const inviteeForButton = button.dataset.invitee;
      const originalLabel = button.textContent;
      button.dataset.submitting = "true";
      button.disabled = true;
      button.textContent = "Preparing transaction…";
      let keepLocked = false;
      try {
        let method;
        let args;
        let label;
        switch (button.dataset.potAction) {
          case "invite-member":
          case "replace-invitation": {
            const invitee = inviteeForButton || field("invitee");
            const status = invitationStatuses.get(invitee);
            if (["Invited", "Invitation pending", "Revocation pending"].includes(status)) {
              throw new Error("An invitation for this wallet is already active or pending.");
            }
            if (!/^G[A-Z2-7]{55}$/.test(invitee || "")) {
              throw new Error("Enter a valid Stellar wallet address.");
            }
            method = "invite_member";
            args = [id, state.wallet, invitee];
            label = button.dataset.potAction === "replace-invitation" ? "Replacement invitation" : "Invitation";
            break;
          }
          case "revoke-invitation":
            method = "revoke_invitation";
            args = [id, state.wallet, inviteeForButton];
            label = "Invitation revocation";
            break;
          case "start-round":
            method = "start_round";
            args = [id, state.wallet];
            label = "Round start";
            break;
          case "request-exit":
            method = "request_exit";
            args = [id, state.wallet];
            label = "Exit request";
            break;
          case "approve-exit":
            method = "approve_exit";
            args = [id, state.wallet, inviteeForButton];
            label = "Exit approval";
            break;
          case "start-election":
            method = "start_election";
            args = [id, state.wallet];
            label = "Curator election";
            break;
          case "vote-curator":
            method = "vote_curator";
            args = [id, field("election-id"), state.wallet, field("candidate")];
            label = "Curator vote";
            break;
          case "propose-failure":
            method = "propose_failure";
            args = [id, state.wallet];
            label = "Failure review proposal";
            break;
          case "confirm-failure":
            method = "confirm_failure";
            args = [id, field("review-id"), state.wallet];
            label = "Failure review confirmation";
            break;
          case "claim-refund":
            method = "claim_refund";
            args = [id, state.wallet];
            label = "Refund claim";
            break;
          case "contribute": {
            const detailResponse = await fetch(`/api/pots/${encodeURIComponent(id)}`, { credentials:"include" });
            if (!detailResponse.ok) {
              const payload = await detailResponse.json().catch(() => ({}));
              throw new Error(payload.error || "Couldn't load the fixed contribution amount.");
            }
            const detail = await detailResponse.json();
            if (detail?.onChain?.pot_id !== id ||
                !Array.isArray(detail.onChain.members) ||
                !detail.onChain.members.includes(state.wallet) ||
                potLifecycleName(detail.onChain.lifecycle) !== "Round active") {
              throw new Error("This Pot is no longer accepting your contribution.");
            }
            if (detail.memberContributionStatus !== false) {
              throw new Error(detail.memberContributionStatus === true
                ? "Your contribution for this round is already confirmed."
                : detail.memberContributionError || "Your contribution status could not be verified. No transaction was prepared.");
            }
            const transactionResponse = await fetch(
              `/api/transactions?potId=${encodeURIComponent(id)}&limit=100`,
              { credentials:"include" }
            );
            const transactionPayload = await transactionResponse.json().catch(() => ({}));
            if (!transactionResponse.ok) {
              throw new Error(transactionPayload.error || "Transaction status is unavailable. Do not retry until it can be checked.");
            }
            if ((transactionPayload.transactions || []).some(transaction =>
              transaction.method === "contribute" && transactionMayHaveBeenBroadcast(transaction))) {
              throw new Error("A contribution transaction is already pending. Check its status before continuing.");
            }
            const fixed = detail?.pot?.fixedContribution || detail?.pot?.fixed_contribution;
            if (!fixed) throw new Error("The fixed contribution amount is not available.");
            if (button.dataset.contributionReviewed !== "true") {
              const review = document.querySelector("#contributionReview");
              if (!review) throw new Error("The contribution review is unavailable.");
              review.hidden = false;
              review.querySelector("[data-confirm-contribution]").focus();
              return;
            }
            delete button.dataset.contributionReviewed;
            const contributionId = Math.floor(Math.random() * 2147483647) + 1;
            method = "contribute";
            args = [id, state.wallet, String(fixed), contributionId];
            label = "Contribution";
            break;
          }
          case "payout":
            method = "execute_payout";
            args = [id];
            label = "Payout";
            break;
          default:
            throw new Error("Unknown pot operation.");
        }
        if (args.some(value => value === undefined || value === "")) {
          throw new Error("Complete the required wallet address or identifier field.");
        }
        const submitted = await prepareSignAndSubmit(method, args, id);
        showTransactionResult(label, submitted);
        const status = String(submitted.status || "").toUpperCase();
        if (status === "SUCCESS" || status === "FAILED") {
          const secondaryPanel = button.closest("[data-secondary-panel]")?.dataset.secondaryPanel;
          await renderPot(id);
          if (secondaryPanel) {
            const refreshedPanel = document.querySelector(`[data-secondary-panel="${secondaryPanel}"]`);
            if (refreshedPanel) refreshedPanel.hidden = false;
          }
          return;
        }
        keepLocked = true;
        button.textContent = "Check transaction status";
        const historyLink = document.createElement("a");
        historyLink.href = "/transactions";
        historyLink.dataset.link = "/transactions";
        historyLink.textContent = " View transaction history";
        button.insertAdjacentElement("afterend", historyLink);
      } catch (error) {
        toast(error.message || "Couldn't prepare the transaction.");
      } finally {
        if (!keepLocked && button.isConnected) {
          button.disabled = false;
          button.textContent = originalLabel;
          delete button.dataset.submitting;
          const confirmButton = document.querySelector("[data-confirm-contribution]");
          if (confirmButton) {
            confirmButton.disabled = false;
            confirmButton.textContent = "Confirm & sign";
          }
        }
      }
    };
  });
  const contributeButton = document.querySelector('[data-pot-action="contribute"]');
  const confirmContribution = document.querySelector("[data-confirm-contribution]");
  const cancelContribution = document.querySelector("[data-cancel-contribution]");
  if (contributeButton && confirmContribution) {
    confirmContribution.onclick = () => {
      if (confirmContribution.disabled) return;
      confirmContribution.disabled = true;
      confirmContribution.textContent = "Preparing transaction…";
      contributeButton.dataset.contributionReviewed = "true";
      contributeButton.click();
    };
  }
  if (cancelContribution) {
    cancelContribution.onclick = () => {
      const review = document.querySelector("#contributionReview");
      if (review) review.hidden = true;
      contributeButton?.focus();
    };
  }
}

function bindPotSecondaryActions() {
  const menu = document.querySelector(".pot-overflow");
  if (menu) {
    menu.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      menu.open = false;
      menu.querySelector("summary")?.focus();
    });
    menu.closest("main")?.addEventListener("click", event => {
      if (!menu.contains(event.target)) menu.open = false;
    });
  }
  document.querySelectorAll("[data-open-secondary]").forEach(button => {
    button.onclick = () => {
      const panel = document.querySelector(`[data-secondary-panel="${button.dataset.openSecondary}"]`);
      if (!panel) return;
      panel.hidden = false;
      if (menu) menu.open = false;
      panel.scrollIntoView({ block:"nearest" });
      panel.querySelector("button, input")?.focus({ preventScroll:true });
    };
  });
  document.querySelectorAll("[data-close-secondary]").forEach(button => {
    button.onclick = () => {
      const panel = button.closest("[data-secondary-panel]");
      if (panel) panel.hidden = true;
      menu?.querySelector("summary")?.focus();
    };
  });
}

async function renderPot(id) {
  if (!state.wallet) {
    renderShell(`<main class="page"><div class="shell"><div class="wallet-state"><h2>Connect your wallet</h2><p>Authenticate with a Stellar Testnet wallet to view this pot and its contract state.</p><button class="btn btn-primary" data-action="connect">Connect Wallet</button></div></div></main>`);
    return;
  }
  let metadata = null;
  let onChain = null;
  let potActivityState = null;
  let memberContributionStatus = null;
  let memberContributionError = null;
  let recentActivity = [];
  let loadError = null;
  try {
    const response = await fetch(`/api/pots/${encodeURIComponent(id)}`, { credentials:"include" });
    const payload = await response.json().catch(() => ({}));
    metadata = payload.pot || null;
    loadError = payload.error || null;
    if (!response.ok) {
      const error = new Error(payload.error || "Couldn't load this pot.");
      throw error;
    }
    onChain = payload.onChain;
    potActivityState = payload.potActivityState || null;
    memberContributionStatus = payload.memberContributionStatus ?? null;
    memberContributionError = payload.memberContributionError || null;
    recentActivity = Array.isArray(payload.recentActivity) ? payload.recentActivity : [];
  } catch (error) {
    loadError = error.message || "Couldn't load this pot.";
  }
  let transactionStateAvailable = false;
  const pendingMethods = new Set();
  let transactionStateError = "Transaction status is unavailable. No Pot actions can be safely submitted right now.";
  try {
    const response = await fetch(`/api/transactions?potId=${encodeURIComponent(id)}&limit=100`, { credentials:"include" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "Couldn't load transaction status.");
    transactionStateAvailable = true;
    for (const transaction of payload.transactions || []) {
      if (transactionMayHaveBeenBroadcast(transaction)) pendingMethods.add(transaction.method);
    }
  } catch (error) {
    transactionStateError = error.message || transactionStateError;
  }
  const name = metadata?.name || "Pot";
  const hasContractState = onChain?.pot_id === id;
  const rawContribution = onChain?.fixed_contribution;
  const contribution = rawContribution == null ? "Not observed" : formatXlm(rawContribution);
  const members = hasContractState && Array.isArray(onChain.members) ? onChain.members : [];
  const targetCount = hasContractState ? Number(onChain.target_count) : null;
  const activeCount = Number(onChain?.active_count ?? members.length);
  const lifecycle = hasContractState ? potLifecycleName(onChain.lifecycle) : "";
  const payoutDoneCount = Number(onChain?.payout_done_count || 0);
  const round = Number(onChain?.round || 0);
  const isMember = members.includes(state.wallet);
  const isManager = [onChain?.creator, onChain?.curator].includes(state.wallet);
  const electionOpen = onChain?.election_open === true;
  const failureReviewOpen = onChain?.failure_review_open === true;
  const clearForAction = !electionOpen && !failureReviewOpen;
  const membershipOpen = lifecycle === "Awaiting members" || lifecycle === "Ready to start";
  const activityAvailable = potActivityState?.available === true;
  const invitations = Array.isArray(potActivityState?.invitations) ? potActivityState.invitations : [];
  const exitRequests = Array.isArray(potActivityState?.exitRequests) ? potActivityState.exitRequests : [];
  const invitationStatuses = new Map(invitations.map(item => [item.address, item.status]));
  const ownExitRequest = exitRequests.find(item => item.address === state.wallet);
  const managerExitRequests = exitRequests.filter(item => item.status === "Requested");
  const activeInvitationCount = invitations.filter(item =>
    item.status === "Invited" || item.status === "Invitation pending").length;
  const inviteCapacityAvailable = targetCount != null && activeCount + activeInvitationCount < targetCount;
  const actionStateAvailable = transactionStateAvailable;
  const contributionFrequency = metadata?.contributionFrequency || metadata?.contribution_frequency || null;
  const hasContributionSchedule = window.GTpotPotUtils.isContributionFrequency(contributionFrequency);
  const frequencyLabel = hasContributionSchedule
    ? window.GTpotPotUtils.CONTRIBUTION_FREQUENCIES[contributionFrequency]
    : null;
  const scheduleAnchorRound = Number(metadata?.scheduleAnchorRound || metadata?.schedule_anchor_round || 0);
  const scheduleAnchorAt = metadata?.scheduleAnchorAt || metadata?.schedule_anchor_at || null;
  const nextScheduleAt = hasContractState && scheduleAnchorRound === round
    ? window.GTpotPotUtils.nextScheduleDate(scheduleAnchorAt, contributionFrequency)
    : null;
  const membershipProgress = hasContractState
    ? window.GTpotPotUtils.membershipProgress(activeCount, targetCount)
    : null;
  const funding = hasContractState
    ? window.GTpotPotUtils.fundingProgress(
      onChain.contribution_count,
      onChain.fixed_contribution,
      targetCount
    )
    : null;
  const actionButton = (action, label, method, attributes = "", style = "outline") => {
    const pending = pendingMethods.has(method);
    return `<button class="btn btn-${style}" data-pot-action="${action}" ${attributes} type="button"${pending ? ' disabled aria-busy="true"' : ""}>${esc(pending ? `${label} — pending confirmation` : label)}</button>`;
  };
  const canStartRound = actionStateAvailable && isManager && clearForAction &&
    (lifecycle === "Ready to start" || lifecycle === "Round completed");
  const canContribute = actionStateAvailable && isMember && clearForAction && lifecycle === "Round active";
  const canExecutePayout = actionStateAvailable && lifecycle === "Ready for payout" && onChain?.round_funded === true;
  const canManageInvitations = actionStateAvailable && isManager && clearForAction && membershipOpen && activityAvailable;
  const canRequestExit = actionStateAvailable && activityAvailable && isMember && clearForAction &&
    (payoutDoneCount === 0 || lifecycle === "Completed") &&
    !["Requested", "Exit request pending"].includes(ownExitRequest?.status);
  const canApproveExit = actionStateAvailable && activityAvailable && isManager && clearForAction && managerExitRequests.length > 0;
  const canStartElection = actionStateAvailable && isMember && !failureReviewOpen && !electionOpen;
  const canVoteCurator = actionStateAvailable && isMember && electionOpen && Number(onChain?.election_id) > 0;
  const hasHeldBalance = /^\d+$/.test(String(onChain?.held ?? "")) &&
    BigInt(String(onChain.held)) > 0n;
  const canProposeFailure = actionStateAvailable && isMember && !electionOpen && !failureReviewOpen &&
    payoutDoneCount === 0 && hasHeldBalance;
  const canConfirmFailure = actionStateAvailable && isMember && failureReviewOpen;
  const canClaimRefund = actionStateAvailable && isMember && hasHeldBalance &&
    (lifecycle === "Refund in progress" || lifecycle === "Burn refund in progress");
  const memberList = members.length
    ? `<ol>${members.map(member => `<li><code>${esc(member)}</code></li>`).join("")}</ol>`
    : `<p>On-chain member order is not available.</p>`;
  const metadataCard = metadata && !hasContractState
    ? `<article class="notice"><strong>Saved application metadata — not verified on-chain</strong><p>Name: ${esc(metadata.name || "Not set")}</p><p>Contribution: ${esc(formatXlm(metadata.fixedContribution ?? metadata.fixed_contribution ?? "Not set"))}</p><p>Configured members: ${esc(metadata.targetCount ?? metadata.target_count ?? "Not set")}</p></article>`
    : "";
  const roundActions = [
    canStartRound ? actionButton("start-round", "Start next round", "start_round", "", "primary") : "",
    canContribute && pendingMethods.has("contribute")
      ? actionButton("contribute", "Contribute", "contribute", "", "primary")
      : canContribute && memberContributionStatus === false
        ? actionButton("contribute", "Contribute", "contribute", "", "primary")
        : "",
    canExecutePayout ? actionButton("payout", "Execute payout", "execute_payout") : ""
  ].filter(Boolean);
  const contributionState = canContribute
    ? pendingMethods.has("contribute")
      ? `<p class="pot-card-meta" role="status">Contribution confirmation is pending. Do not submit another contribution.</p>`
      : memberContributionStatus === true
        ? `<p class="pot-card-meta" role="status">Your contribution for Round ${round} is confirmed.</p>`
        : memberContributionStatus === false
          ? `<p class="pot-card-meta">Your fixed contribution is due for Round ${round}.</p>`
          : `<p class="pot-card-meta" role="status">${esc(memberContributionError || "Contribution status could not be verified. No contribution action is available.")}</p>`
    : "";
  const contributionReview = canContribute && memberContributionStatus === false && !pendingMethods.has("contribute")
    ? `<div class="contribution-review" id="contributionReview" hidden><h3>Review contribution</h3><p>Round ${round}: <strong>${esc(contribution)}</strong> fixed contribution.</p><p class="pot-card-meta">The contract must confirm this payment before progress updates.</p><button class="btn btn-primary" type="button" data-confirm-contribution>Confirm &amp; sign</button> <button class="btn btn-outline" type="button" data-cancel-contribution>Cancel</button></div>`
    : "";
  const invitationRows = invitations.map(invitation => {
    const encodedInvitee = esc(invitation.address);
    const inviteLink = `${location.origin}/pots/join?potId=${encodeURIComponent(id)}&invitee=${encodeURIComponent(invitation.address)}`;
    let controls = "";
    if (invitation.status === "Invited") {
      controls = `${actionButton("revoke-invitation", "Revoke", "revoke_invitation", `data-invitee="${encodedInvitee}"`)} <button class="btn btn-outline" type="button" data-action="copy" data-copy="${esc(inviteLink)}">Copy invitation link</button>`;
    } else if (invitation.status === "Revoked" && inviteCapacityAvailable) {
      controls = actionButton("replace-invitation", "Replace invitation", "invite_member", `data-invitee="${encodedInvitee}"`);
    }
    return `<li><code>${encodedInvitee}</code> — ${esc(invitation.status)} ${controls}</li>`;
  }).join("");
  const invitationControl = canManageInvitations
    ? `<div class="field"><label for="inviteeAddress">Member wallet address</label><input id="inviteeAddress" data-pot-input="invitee" autocomplete="off" placeholder="G…"></div><button class="btn btn-primary" data-pot-action="invite-member" data-new-invitation type="button" disabled>Invite member</button>${inviteCapacityAvailable ? "" : `<p class="pot-card-meta">The configured member capacity is already reserved by joined members and active invitations.</p>`}<p class="pot-card-meta">Invitation status is derived from confirmed application transactions; contract eligibility is checked again when the wallet joins.</p>${invitations.length ? `<h4>Invitation activity</h4><ul>${invitationRows}</ul>` : `<p>No application-recorded invitations.</p>`}`
    : isManager && membershipOpen && !activityAvailable
      ? `<div class="notice error"><strong>Invitation state unavailable</strong><p>${esc(potActivityState?.error || "Do not send a duplicate invitation until transaction history is available.")}</p></div>`
      : "";
  const exitRequestMarkup = ownExitRequest
    ? `<p class="pot-card-meta">Your exit request: ${esc(ownExitRequest.status)}.</p>`
    : "";
  const exitApprovalMarkup = canApproveExit
    ? `<h4>Pending exit requests</h4><ul>${managerExitRequests.map(request =>
      `<li><code>${esc(request.address)}</code> ${actionButton("approve-exit", "Approve exit", "approve_exit", `data-invitee="${esc(request.address)}"`)}</li>`
    ).join("")}</ul>`
    : "";
  const membershipPanelContent = [
    canManageInvitations || (isManager && membershipOpen && !activityAvailable) ? invitationControl : "",
    canRequestExit ? actionButton("request-exit", "Request my exit", "request_exit") : "",
    exitRequestMarkup,
    exitApprovalMarkup
  ].filter(Boolean).join("");
  const hasMembershipPanel = canManageInvitations ||
    (isManager && membershipOpen && !activityAvailable) ||
    canRequestExit || ownExitRequest || canApproveExit;
  const membershipActions = hasMembershipPanel
    ? [`<section class="form-card pot-secondary-panel" data-secondary-panel="membership" hidden><div class="pot-secondary-heading"><h3>Invitations and membership</h3><button class="btn btn-outline" type="button" data-close-secondary>Close</button></div>${membershipPanelContent}</section>`]
    : [];
  const curatorActions = [
    canStartElection ? actionButton("start-election", "Start curator election", "start_election", "", "primary") : "",
    canVoteCurator ? `<div class="field" style="margin-top:18px"><label for="electionId">Election ID</label><input id="electionId" data-pot-input="election-id" value="${esc(onChain.election_id)}" readonly></div><div class="field"><label for="candidateAddress">Candidate wallet address</label><input id="candidateAddress" data-pot-input="candidate" autocomplete="off" placeholder="G…"></div>${actionButton("vote-curator", "Vote for curator", "vote_curator")}` : ""
  ].filter(Boolean);
  const failureActions = [
    canProposeFailure ? actionButton("propose-failure", "Propose failure review", "propose_failure") : "",
    canConfirmFailure ? `<div class="field" style="margin-top:18px"><label for="failureReviewId">Failure review ID</label><input id="failureReviewId" data-pot-input="review-id" value="${esc(onChain.failure_review_id)}" readonly></div>${actionButton("confirm-failure", "Confirm failure review", "confirm_failure")}` : "",
    canClaimRefund ? actionButton("claim-refund", "Claim available refund", "claim_refund") : ""
  ].filter(Boolean);
  const actionSections = [
    roundActions.length || contributionState
      ? `<section class="form-card"><h3>Next action</h3>${contributionState}${roundActions.join(" ")}${contributionReview}</section>`
      : "",
    membershipActions,
    curatorActions.length
      ? `<section class="form-card pot-secondary-panel" data-secondary-panel="curator" hidden><div class="pot-secondary-heading"><h3>Curator controls</h3><button class="btn btn-outline" type="button" data-close-secondary>Close</button></div><p class="pot-card-meta">Curator elections and approvals remain subject to the contract's rules.</p>${curatorActions.join(" ")}</section>`
      : "",
    failureActions.length
      ? `<section class="form-card pot-secondary-panel" data-secondary-panel="failure" hidden><div class="pot-secondary-heading"><h3>Failure review and refunds</h3><button class="btn btn-outline" type="button" data-close-secondary>Close</button></div><p class="pot-card-meta">Only use these actions when the contract indicates the matching review or refund is available.</p>${failureActions.join(" ")}</section>`
      : ""
  ].flat().filter(Boolean);
  const secondaryMenuItems = [
    hasMembershipPanel
      ? `<button type="button" role="menuitem" data-open-secondary="membership">${canManageInvitations || (isManager && membershipOpen) ? "Manage invitations and membership" : "Membership and exits"}</button>`
      : "",
    curatorActions.length ? `<button type="button" role="menuitem" data-open-secondary="curator">Curator election</button>` : "",
    failureActions.length ? `<button type="button" role="menuitem" data-open-secondary="failure">Failure review and refunds</button>` : ""
  ].filter(Boolean);
  const overflowMenu = secondaryMenuItems.length
    ? `<details class="pot-overflow"><summary aria-label="More Pot actions" title="More Pot actions">•••</summary><div class="pot-overflow-menu" role="menu">${secondaryMenuItems.join("")}</div></details>`
    : "";
  const actionsMarkup = !hasContractState
    ? `<div class="notice" style="margin-top:24px"><strong>No pot actions are available</strong><p>There is no verified on-chain Pot state for this ID. Review <a href="/transactions" data-link="/transactions">transaction history</a>; do not submit another operation against this metadata record.</p></div>`
    : !actionStateAvailable
      ? `<div class="notice error" style="margin-top:24px"><strong>Pot actions unavailable</strong><p>${esc(transactionStateError)}</p></div>`
      : actionSections.length
        ? `<div class="pot-control-grid" style="margin-top:24px">${actionSections.join("")}</div>`
        : `<div class="notice" style="margin-top:24px"><strong>No actions are currently available to this wallet.</strong></div>`;
  const potLink = `${location.origin}/pots/join?potId=${encodeURIComponent(id)}`;
  const memberLabel = `<span>Members</span>`;
  const fundingLabel = `<span class="pot-label-with-info"><span>Funding round</span>${infoHint("fundingRoundInfo", "funding progress", "Progress reflects contributions confirmed by the contract for the current round.")}</span>`;
  const memberProgressMarkup = membershipProgress
    ? `<div class="pot-progress-block"><div class="pot-progress-label">${memberLabel}<strong>${membershipProgress.current} of ${membershipProgress.total} joined</strong></div><div class="progress" role="progressbar" aria-label="Members" aria-valuemin="0" aria-valuemax="${membershipProgress.total}" aria-valuenow="${membershipProgress.current}"><span style="width:${membershipProgress.percent}%"></span></div></div>`
    : `<div class="pot-progress-block"><strong>Members</strong><p class="pot-card-meta">Progress unavailable until contract state is verified.</p></div>`;
  const fundingMarkup = funding
    ? `<div class="pot-progress-block"><div class="pot-progress-label">${fundingLabel}<strong>${esc(formatXlm(funding.contributed))} of ${esc(formatXlm(funding.target))}</strong></div><div class="progress" role="progressbar" aria-label="Funding round" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${funding.percent}"><span style="width:${funding.percent}%"></span></div><p class="pot-card-meta">${esc(formatXlm(funding.remaining))} remaining</p></div>`
    : `<div class="pot-progress-block"><div class="pot-progress-label">${fundingLabel}</div><p class="pot-card-meta">Progress unavailable until contract state is verified.</p></div>`;
  const nextScheduleLabel = nextScheduleAt
    ? new Date(nextScheduleAt).toLocaleDateString(undefined, { year:"numeric", month:"short", day:"numeric" })
    : "Not available yet";
  const scheduleMarkup = hasContributionSchedule
    ? `<div class="pot-schedule"><span>Contribution frequency</span><strong>${esc(frequencyLabel)}</strong><span>Current cycle</span><strong>${round > 0 ? `Round ${esc(round)}` : "Not started"}</strong><span>Next cycle target date</span><strong>${esc(nextScheduleLabel)}</strong><p>Displayed group schedule only; contribution timing is not enforced by the contract.</p></div>`
    : "";
  const recentActivityMarkup = recentActivity.length
    ? `<ul class="pot-recent-activity">${recentActivity.map(activity => {
      const methodName = String(activity.method || "Pot activity").replace(/_/g, " ");
      const confirmedAt = activity.confirmedAt && Number.isFinite(new Date(activity.confirmedAt).getTime())
        ? new Date(activity.confirmedAt).toLocaleString()
        : "Date unavailable";
      return `<li><span>${esc(methodName)}</span><time>${esc(confirmedAt)}</time></li>`;
    }).join("")}</ul>`
    : `<p class="pot-card-meta">No recent confirmed app activity is recorded.</p>`;
  const potInformation = `<section class="pot-information"><h2>Pot information</h2><dl><dt>Fixed contribution</dt><dd>${esc(contribution)}</dd><dt>Status</dt><dd>${esc(lifecycle || displayChainValue(null))}</dd><dt>Current round</dt><dd>${round > 0 ? esc(round) : "Not started"}</dd><dt>Configured members</dt><dd>${targetCount == null ? "Not observed" : esc(targetCount)}</dd><dt>Round contributions</dt><dd>${esc(displayChainValue(hasContractState ? onChain.contribution_count : null))}</dd><dt>Round funded</dt><dd>${!hasContractState || onChain.round_funded == null ? "Not observed" : onChain.round_funded ? "Yes" : "No"}</dd><dt>Held in Pot</dt><dd>${hasContractState && onChain.held != null ? esc(formatXlm(onChain.held)) : "Not observed"}</dd><dt>Curator</dt><dd>${esc(displayChainValue(hasContractState ? onChain.curator : null))}</dd></dl><a href="/transactions" data-link="/transactions">View transaction history</a></section>`;
  renderShell(`<main class="page"><div class="shell">
    <div class="page-heading pot-page-heading">
      <div><span class="prototype-label">Stellar Testnet</span><h1>${esc(name)}</h1><p>Pot ID <code>${esc(id)}</code></p></div>
      <div class="pot-heading-actions">${overflowMenu}<a class="btn btn-outline" href="/pots" data-link="/pots">Back to My Pots</a><button class="btn btn-outline" type="button" data-action="copy" data-copy="${esc(potLink)}">Copy pot link</button></div>
    </div>
    ${loadError ? `<div class="notice error"><p>${esc(loadError)}</p></div>` : ""}
    ${metadataCard}
    <section class="pot-overview" aria-label="${hasContributionSchedule ? "Pot progress and schedule" : "Pot progress"}">
      ${memberProgressMarkup}
      ${fundingMarkup}
      ${scheduleMarkup}
    </section>
    ${actionsMarkup}
    <div class="pot-grid pot-details-grid">
      <article class="pot-card"><div class="pot-card-title-row"><h2>Members and payout order</h2>${infoHint("payoutOrderInfo", "members and payout order", "The creator gets paid first, then members in the order they joined. The smart contract sets each recipient and payout amount.")}</div>${memberList}</article>
      <article class="pot-card"><h2>Recent activity</h2>${recentActivityMarkup}<a href="/transactions" data-link="/transactions">View transaction history</a></article>
    </div>
    ${potInformation}
  </div></main>`);
  if (hasContractState && transactionStateAvailable) {
    bindPotActions(id, invitationStatuses);
    bindPotSecondaryActions();
    const inviteInput = document.querySelector('[data-pot-input="invitee"]');
    const inviteButton = document.querySelector('[data-new-invitation]');
    if (inviteInput && inviteButton) {
      const updateInviteButton = () => {
        const invitee = inviteInput.value.trim();
        const status = invitationStatuses.get(invitee);
        inviteButton.disabled = !inviteCapacityAvailable ||
          !/^G[A-Z2-7]{55}$/.test(invitee) ||
          ["Invited", "Invitation pending", "Revocation pending"].includes(status) ||
          pendingMethods.has("invite_member");
      };
      inviteInput.addEventListener("input", updateInviteButton);
      updateInviteButton();
    }
  }
}

async function renderTransactionHistory() {
  if (!state.wallet) {
    renderShell(`<main class="page"><div class="shell"><div class="wallet-state"><h2>Connect your wallet</h2><p>Authenticate to view transactions for your account.</p><button class="btn btn-primary" data-action="connect">Connect Wallet</button></div></div></main>`);
    return;
  }
  renderShell(`<main class="page"><div class="shell"><div class="page-heading"><div><h1>Transaction history</h1><p>Transactions associated with your authenticated wallet.</p></div></div><span class="prototype-label">Stellar Testnet</span><div id="transactionHistory" class="history-list"><p>Loading transaction history…</p></div></div></main>`);
  const container = document.querySelector("#transactionHistory");
  try {
    const response = await fetch("/api/transactions", { credentials:"include" });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || "Couldn't load transaction history.");
    }
    const payload = await response.json();
    const transactions = payload.transactions || [];
    container.innerHTML = transactions.length ? transactions.map(transaction => {
      const timestamp = transaction.createdAt ? new Date(transaction.createdAt).toLocaleString() : "Time unavailable";
      const terminal = ["SUCCESS","FAILED"].includes(String(transaction.status || "").toUpperCase());
      const checkButton = terminal ? "" : `<button class="btn btn-outline" type="button" data-check-transaction="${esc(transaction.id)}">Check status</button>`;
      return `<article class="notice history-item"><div><strong>${esc(String(transaction.method || "").replace(/_/g, " "))}</strong><p>${esc(transaction.status)} · ${esc(timestamp)}</p>${transaction.potId ? `<p>Pot ${esc(transaction.potId)}</p>` : ""}${transaction.hash ? `<code>${esc(transaction.hash)}</code>` : ""}<p>${checkButton}</p></div></article>`;
    }).join("") : `<div class="notice"><strong>No transactions recorded</strong><p>Prepared, submitted and confirmed pot operations will appear here.</p></div>`;
    container.querySelectorAll("[data-check-transaction]").forEach(button => {
      button.onclick = async () => {
        button.disabled = true;
        try {
          const statusResponse = await fetch(`/api/contracts/transactions/${encodeURIComponent(button.dataset.checkTransaction)}`, {
            credentials:"include"
          });
          const result = await statusResponse.json().catch(() => ({}));
          if (!statusResponse.ok) {
            toast(result.error || "The transaction outcome is unresolved. Do not sign again.");
            button.disabled = false;
            return;
          }
          showTransactionResult("Transaction", result);
          await renderTransactionHistory();
        } catch (error) {
          button.disabled = false;
          toast(`Confirmation check failed: ${error.message}. Do not sign again.`);
        }
      };
    });
  } catch (error) {
    container.innerHTML = `<div class="notice error"><strong>Transaction history unavailable</strong><p>${esc(error.message || "Couldn't load transaction history.")}</p></div>`;
  }
}

async function renderNotifications() {
  if (!state.wallet) {
    renderShell(`<main class="page"><div class="shell"><div class="wallet-state"><h2>Connect your wallet</h2><p>Authenticate to view notifications for your account.</p><button class="btn btn-primary" data-action="connect">Connect Wallet</button></div></div></main>`);
    return;
  }
  renderShell(`<main class="page"><div class="shell"><div class="page-heading"><div><h1>Notifications</h1><p>In-app updates associated with your wallet.</p></div></div><div id="notificationList" class="history-list"><p>Loading notifications…</p></div></div></main>`);
  const container = document.querySelector("#notificationList");
  try {
    const response = await fetch("/api/notifications", { credentials:"include" });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || "Couldn't load notifications.");
    }
    const payload = await response.json();
    const notifications = payload.notifications || [];
    container.innerHTML = notifications.length ? notifications.map(notification => {
      const read = Boolean(notification.read);
      const timestamp = notification.created_at || notification.createdAt;
      return `<article class="notice history-item"><div><strong>${esc(notification.title)}</strong><p>${esc(notification.body)}</p>${timestamp ? `<small>${esc(new Date(timestamp).toLocaleString())}</small>` : ""}</div>${read ? `<span>Read</span>` : `<button class="btn btn-outline" type="button" data-notification-read="${esc(notification.id)}">Mark as read</button>`}</article>`;
    }).join("") : `<div class="notice"><strong>No notifications</strong><p>New in-app updates will appear here.</p></div>`;
    container.querySelectorAll("[data-notification-read]").forEach(button => {
      button.onclick = async () => {
        button.disabled = true;
        try {
          const readResponse = await fetch("/api/notifications/read", {
            method:"POST",
            credentials:"include",
            headers:{ "Content-Type":"application/json" },
            body:JSON.stringify({ id:button.dataset.notificationRead })
          });
          if (!readResponse.ok) {
            const result = await readResponse.json().catch(() => ({}));
            throw new Error(result.error || "Couldn't update the notification.");
          }
          await renderNotifications();
        } catch (error) {
          button.disabled = false;
          toast(error.message || "Couldn't update the notification.");
        }
      };
    });
  } catch (error) {
    container.innerHTML = `<div class="notice error"><strong>Notifications unavailable</strong><p>${esc(error.message || "Couldn't load notifications.")}</p></div>`;
  }
}

function renderLearn() {
  renderShell(`<main class="page"><div class="shell"><div class="page-heading"><div><h1>Learn.</h1><p>Understand group savings, contributions and Stellar Testnet.</p></div></div><div class="learn-grid"><nav class="learn-nav">
    <a href="#about" data-learn-nav>About</a><a href="#contributions" data-learn-nav>Contributions</a><a href="#payouts" data-learn-nav>Payouts</a><a href="#stellar" data-learn-nav>Stellar</a><a href="#varial-wallet" data-learn-nav>Varial Wallet</a><a href="#testnet" data-learn-nav>Testnet</a><a href="#support" data-learn-nav>Support</a>
  </nav><div>
    <section class="learn-section" id="about" data-learn-section><h2>About</h2><p>GTpot is a rotating savings platform for friends, families and communities, designed around fixed contributions and sequential payouts.</p></section>
    <section class="learn-section" id="contributions" data-learn-section><h2>Contributions</h2><p>Each member contributes the same fixed amount during each round.</p></section>
    <section class="learn-section" id="payouts" data-learn-section><h2>Payouts</h2><p>Payout order is sequential. Pot creator receives the first payout, followed by members in joining order. Payout eligibility requires all required contributions for the active round.</p></section>
    <section class="learn-section" id="stellar" data-learn-section><h2>Stellar</h2><p>GTpot uses Stellar Testnet for wallet authentication. Testnet XLM has no real value.</p></section>
    <section class="learn-section" id="varial-wallet" data-learn-section><h2>Varial Wallet</h2><p>GTpot supports Varial (formerly Freighter) wallets.</p></section>
    <section class="learn-section" id="testnet" data-learn-section><h2>Testnet</h2><p>Wallet authentication is configured for Stellar Testnet. Testnet XLM has no real value.</p></section>
    <section class="learn-section" id="support" data-learn-section><h2>Support</h2><p>Need help? Email us at <a href="mailto:support@grouptrustpot.xyz">support@grouptrustpot.xyz</a>.</p></section>
  </div></div></div></main>`);
  document.querySelectorAll("[data-faq]").forEach(b => b.addEventListener("click", () => b.closest(".faq-item").classList.toggle("open")));
  const navLinks = [...document.querySelectorAll("[data-learn-nav]")];
  const sections = [...document.querySelectorAll("[data-learn-section]")];
  const observer = new IntersectionObserver(entries => {
    const visible = entries.filter(entry => entry.isIntersecting).sort((a,b) => b.intersectionRatio-a.intersectionRatio)[0];
    if (!visible) return;
    navLinks.forEach(link => link.classList.toggle("active", link.getAttribute("href") === `#${visible.target.id}`));
  }, { rootMargin:"-20% 0px -65% 0px", threshold:[0,.25,.5] });
  sections.forEach(section => observer.observe(section));
}

function legalPage(title, version, intro, sections) {
  const versionLine = title === "Terms of Use"
    ? `Version ${version} · 22 December 2026`
    : `Version ${version} · Effective 22 December 2026`;
  renderShell(`<main class="page legal-page"><div class="shell"><article><div class="legal-heading"><h1>${esc(title)}</h1><p>${esc(versionLine)}</p></div>${sections.map(([heading, copy]) => `<section><h2>${esc(heading)}</h2>${copy}</section>`).join("")}<p class="legal-intro">${esc(intro)}</p></article></div></main>`);
}

function renderTerms() {
  legalPage("Terms of Use", "1.0", "These Terms govern use of GTpot and its rotating savings features.", [
    ["Service description", "<p>GTpot is a rotating group savings application built around fixed contributions and sequential payouts using Stellar Testnet XLM. It is not a bank account, investment product or guaranteed-return service.</p>"],
    ["Eligibility", "<p>You must be legally able to enter an agreement in the place where you use GTpot. You must also comply with applicable local law.</p>"],
    ["Wallet responsibility", "<p>GTpot does not collect wallet recovery phrases or private keys. You are responsible for wallet credentials and approving every transaction.</p>"],
    ["Joining a pot", "<p>Before joining, you must review the pot details and affirmatively accept the Terms and Risk Disclosure, and review the Privacy Policy. Acceptance is required and cannot be preselected.</p>"],
    ["Membership", "<p>A pot requires at least 3 and no more than 10 members, including the creator. The configured target must be reached before the first round begins.</p>"],
    ["Contributions", "<p>Every member contributes the same fixed XLM amount in every round, including after receiving a payout. No recurring wallet payment is created by GTpot.</p>"],
    ["Payout order", "<p>The creator is the first recipient. Other members receive payouts in joining order. The creator cannot select an arbitrary recipient.</p>"],
    ["Missed contributions", "<p>If a member misses a contribution, the round remains pending and no incomplete payout proceeds. GTpot does not automatically remove members or redistribute funds.</p>"],
    ["Refunds and recovery", "<p>There are no automatic refunds or clawbacks in the MVP. Funds already paid to a member are outside GTpot's automatic recovery authority.</p>"],
    ["Blockchain risks", "<p>Blockchain transactions may be irreversible or delayed. XLM volatility, wallet failures, network congestion and smart-contract vulnerabilities may affect results.</p>"],
    ["Prohibited use", "<p>You may not use GTpot for fraud, unlawful activity, sanctions evasion, abuse or attempted interference with the service or contracts.</p>"],
    ["Liability", "<p>GTpot is provided subject to applicable law and may be subject to limitations that are not permitted to be excluded in some jurisdictions.</p>"],
    ["Changes", "<p>Material Terms changes require appropriate notice and renewed acceptance where legally appropriate.</p>"]
  ]);
}

function renderPrivacy() {
  legalPage("Privacy Policy", "1.0", "This Policy explains how GTpot processes information in the current application.", [
    ["Information processed", "<p>GTpot may process wallet addresses, profile identifiers, wallet challenge status, pot membership and participation data, Terms acceptance records, security logs and support information.</p>"],
    ["Wallet and blockchain data", "<p>Public blockchain records may identify wallet addresses and transactions. GTpot cannot alter or erase confirmed public blockchain records.</p>"],
    ["Technical data", "<p>The application may process IP addresses, browser information, device information, session identifiers and security logs. The current session mechanism uses an HttpOnly cookie.</p>"],
    ["Supabase", "<p>Supabase is used for server-backed profile/session and acceptance records where configured. Secret keys remain server-side.</p>"],
    ["Local storage", "<p>The website may store pot data in browser local storage. It is not the authority for identity or financial state.</p>"],
    ["Use", "<p>Information is used for authentication, profile and pot participation records, session security, service reliability and support.</p>"],
    ["International transfers", "<p>Information may be processed outside the user's country. Transfer safeguards require review based on the user's jurisdiction and final provider arrangements.</p>"],
    ["Retention", "<p>Session records expire or are invalidated on logout. Acceptance records remain as versioned legal records. Public blockchain records are outside GTpot retention control.</p>"],
    ["Privacy rights", "<p>Subject to law, users may request access, correction or deletion and may have additional EU, UK, California or Nigeria rights.</p>"],
    ["Security", "<p>Reasonable safeguards are used, but no security system is guaranteed to prevent every incident.</p>"]
  ]);
}

function renderRiskDisclosure() {
  legalPage("Risk Disclosure", "1.0", "This disclosure explains material risks of participating in a GTpot savings pot.", [
    ["Trust and missed contributions", "<p>A member may fail to contribute. The round remains pending and payout does not proceed. A stalled pot may affect expected timing for every member.</p>"],
    ["No guarantees", "<p>GTpot does not guarantee contributions, payouts, timing or participant behaviour.</p>"],
    ["Refunds and recovery", "<p>There are no automatic refunds or clawbacks in the MVP. Funds already paid to a member may not be recoverable.</p>"],
    ["Blockchain transaction risk", "<p>Transactions may fail or become irreversible after confirmation. Incorrect transaction details or compromised wallet security may cause loss.</p>"],
    ["XLM risk", "<p>XLM can change in value and Testnet XLM has no real monetary value.</p>"],
    ["Smart-contract risk", "<p>Contract bugs, protocol failures and implementation defects can affect execution and asset custody.</p>"],
    ["Service and regulatory risk", "<p>Network outages, wallet-provider outages, changes in law or geographic restrictions may affect availability or use.</p>"],
    ["No investment or yield", "<p>GTpot is not an investment product and does not offer interest, yield or guaranteed returns.</p>"]
  ]);
}

function renderCookiePolicy() {
  legalPage("Cookie Policy", "1.0", "This page describes browser storage used by the GTpot application.", [
    ["Essential session cookie", "<p>The application uses an HttpOnly session cookie (<code>gtpot_session</code> locally or <code>__Host-gtpot_session</code> in production) to maintain the authenticated application session.</p>"],
    ["Local storage", "<p>Pot data may be stored in browser local storage. It is not authoritative identity or financial data.</p>"],
    ["Optional analytics", "<p>No nonessential analytics or advertising provider is confirmed by the current application code. If added, consent controls should be implemented where required.</p>"],
    ["Wallet-provider storage", "<p>A selected wallet provider may use its own browser storage or cookies under that provider's policies.</p>"]
  ]);
}

function renderNotFound() {
  renderShell(`<main class="page"><div class="shell"><h1>Page not found</h1><p class="section-copy">The requested GTpot page does not exist.</p><a class="btn btn-primary" href="/" data-link="/">Return home</a></div></main>`);
}

fetch("/api/me", { credentials:"include" })
  .then(response => response.ok ? response.json() : null)
  .then(session => {
    state.wallet = session?.authenticated ? session.address : null;
  })
  .catch(() => { state.wallet = null; })
  .finally(route);
