const app = document.getElementById("app");

const state = {
  wallet: null,
  moreOpen: false,
  mobileOpen: false,
  profileOpen: false,
};

const logoBlack = "/uploads/public/gtpot-logo-black.svg";
const logoWhite = "/uploads/public/gtpot-logo-white.svg";

function esc(value = "") {
  return String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[c]));
}

function route() {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  window.scrollTo({ top: 0, behavior: "auto" });
  if (path === "/") renderHome();
  else if (path === "/pots") renderPots();
  else if (path === "/pots/create") renderCreate();
  else if (path === "/pots/join") renderJoin();
  else if (path.startsWith("/pots/") && path !== "/pots/create" && path !== "/pots/join") renderPot(path.split("/").pop());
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

  const link = event.target.closest("[data-link]");
  if (link) {
    event.preventDefault();
    navigate(link.dataset.link);
  }
});
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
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
        <div><a class="brand" href="/" data-link="/"><img src="${logoWhite}" alt=""> <span>GTpot</span></a><p>Pot in. Pay out.</p><p><a href="mailto:support@grouptrustpot.xyz">support@grouptrustpot.xyz</a></p></div>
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
  if (action === "demo-step") {
    document.querySelectorAll("[data-action='demo-step']").forEach(b => b.classList.toggle("active", b === event.currentTarget));
    document.querySelector(".demo-panel").innerHTML = demoContent(Number(event.currentTarget.dataset.step));
  }
  if (action === "focusJoin") document.querySelector("#heroPotId")?.focus();
  if (action === "copy") copyText(event.currentTarget.dataset.copy);
}

function connectWallet() {
  openWalletModal();
}

async function logoutWallet() {
  try {
    const response = await fetch("/api/auth/logout", { method:"POST", credentials:"include" });
    if (!response.ok) throw new Error("Logout request failed");
  } catch (_) {
    toast("Couldn't log out. Please try again.");
    return;
  }
  if (stellarKit) await stellarKit.disconnect().catch(() => {});
  state.wallet = null;
  state.profileOpen = false;
  state.moreOpen = false;
  state.mobileOpen = false;
  toast("Logged out");
  route();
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
    document.querySelector("#varialStatus").textContent = available ? "Installed" : "";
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
  if (walletRequestPending || state.wallet) return;
  walletRequestPending = true;
  const status = document.querySelector("#walletModalStatus");
  status.classList.remove("error");
  status.textContent = "Waiting for wallet confirmation…";
  let authenticated = false;
  let kit = null;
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
    kit.setWallet(providerId);
    const result = await kit.fetchAddress();
    if (!result?.address) throw new Error("No account address was returned.");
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
    const verifyResponse = await fetch("/api/auth/verify", {
      method:"POST",
      headers:{ "Content-Type":"application/json" },
      credentials:"include",
      body:JSON.stringify({ address:result.address, signedTransaction:signed.signedTxXdr })
    });
    if (!verifyResponse.ok) throw new Error("Wallet ownership verification failed.");
    const verifiedSession = await verifyResponse.json();
    if (verifiedSession.address !== result.address) throw new Error("Wallet ownership verification failed.");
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
    status.textContent = cancelled ? "Connection cancelled." : "Couldn't connect. Please try again.";
  } finally {
    walletRequestPending = false;
  }
}

function copyText(text) {
  navigator.clipboard?.writeText(text).then(() => toast("Copied")).catch(() => toast("Copy unavailable"));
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
        <span class="wallet-name"><img id="varialIcon" alt="" src=""><span>Varial</span></span><small id="varialStatus"></small>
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
        <h1>A better way<br>to save together.</h1>
        <p class="hero-desc">A Stellar Testnet prototype for rotating group savings.</p>
        <div class="hero-actions">
          <a class="btn btn-primary" href="/pots/create" data-link="/pots/create">＋ Create Pot</a>
          <a class="btn btn-outline" href="/pots/join" data-link="/pots/join">Join Pot</a>
        </div>
        <form class="join-command" id="heroJoin">
          <span class="prompt">›</span>
          <input id="heroPotId" name="pot" placeholder="Enter Pot ID or invitation link" aria-label="Enter Pot ID or invitation link">
          <button type="submit" aria-label="View Pot">→</button>
        </form>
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
    <section class="final-cta"><div class="shell cta-inner"><div><h2>Pot in. Pay out.</h2><p>Create a savings pot of your own or join an existing circle.</p></div><div class="cta-actions"><a class="btn btn-light" href="/pots/create" data-link="/pots/create">＋ Create Pot</a><a class="btn btn-outline" href="/pots/join" data-link="/pots/join">Join Pot</a></div></div></section>
  </main>`);
  document.querySelector("#heroJoin")?.addEventListener("submit", event => {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("pot");
    navigate(value ? `/pots/join?potId=${encodeURIComponent(value)}` : "/pots/join");
  });
  document.querySelectorAll("[data-faq]").forEach(b => b.addEventListener("click", () => b.closest(".faq-item").classList.toggle("open")));
  bindGlobalActions();
  setupHowItWorksChat();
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
      <h2>Designed for clear turns.</h2>
      <p class="statistics-subtitle">The MVP is designed around manual XLM contributions and a predetermined payout order. Current pot flows are local demos; no on-chain contributions or payouts are available.</p>
      <div class="statistics-grid">
        <div class="stat"><strong>XLM</strong><span>TESTNET ASSET</span><small>NO MAINNET ASSET FLOWS</small></div>
        <div class="stat"><strong>Manual</strong><span>CONTRIBUTIONS</span><small>NO AUTOMATIC WALLET PAYMENTS</small></div>
        <div class="stat"><strong>Ordered</strong><span>PAYOUT MODEL</span><small>CREATOR FIRST, THEN JOIN ORDER</small></div>
        <div class="stat"><strong>Demo</strong><span>CURRENT POT FLOWS</span><small>NO POOLED FUNDS OR LIVE CONTRACT</small></div>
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
    ["Why use GTpot?", "The planned model is designed around fixed contributions and a defined payout order. The current demo does not create on-chain records."]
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
    ["What is GTpot?", "GTpot is a Stellar Testnet prototype for a rotating group-savings model. The current create and join flows are local demos; they do not handle pooled funds or submit financial transactions."],
    ["How do I create or join a pot?", "The website provides local demo previews of pot creation and joining. These previews do not create an on-chain pot or join a live savings group."],
    ["How are payouts determined?", "The planned MVP uses a predetermined order, starting with the creator, and requires all contributions before a creator-triggered payout. Payouts are not available in the current demo."],
    ["What happens if a member doesn't contribute?", "In the planned model, the round remains incomplete until all required contributions are received. GTpot cannot guarantee future contributions. The current demo does not track contributions or perform payouts."],
    ["Does GTpot offer interest or investment returns?", "No. GTpot is designed for rotating group savings and does not generate interest or investment returns."],
  ];
  return `<section class="section" id="faq"><div class="shell faq"><div><h2>Frequently Asked Questions</h2></div><div>${items.map(([q,a])=>`<div class="faq-item"><button data-faq>${esc(q)} <span>＋</span></button><p>${esc(a)}</p></div>`).join("")}${full ? "" : '<br><a class="btn btn-outline" href="/learn#faq" data-link="/learn#faq">View All FAQs ›</a>'}</div></div></section>`;
}

function renderPots() {
  if (!state.wallet) {
    renderShell(`<main class="pots-sign-in"><div class="pots-sign-in-inner">
      <img class="pots-sign-in-logo" src="${logoWhite}" alt="GTpot">
      <p class="pots-sign-in-tagline">Pot in. Pay out.</p>
      <button class="btn btn-primary pots-sign-in-button" data-action="connect">Sign in</button>
    </div></main>`);
    bindGlobalActions();
    return;
  }
  const pots = demoPots();
  renderShell(`<main class="page"><div class="shell"><div class="page-heading"><div><h1>My Pots</h1><p>Preview pots saved in this browser. Live contributions and payouts are not available.</p></div><div class="pot-actions"><a class="btn btn-primary" href="/pots/create" data-link="/pots/create">＋ Create Pot</a><a class="btn btn-outline" href="/pots/join" data-link="/pots/join">Join Pot</a></div></div><span class="prototype-label">LOCAL DEMO — no on-chain pot data</span><div class="tabs"><button class="active">All Pots</button><button>Active</button><button>Completed</button></div>${pots.length ? `<div class="pot-grid">${pots.map(p=>potCard(p)).join("")}</div>` : `<div class="notice"><strong>No demo pots in this browser</strong><p>Create a local preview or enter a Pot ID to view the demo flow. No live pot is created or joined.</p></div>`}</div></main>`);
}

function demoPots() {
  try { return JSON.parse(localStorage.getItem("gtpot-demo-pots") || "[]"); } catch (_) { return []; }
}

function potCard(p) {
  return `<article class="pot-card"><h3>${esc(p.name)}</h3><div class="pot-card-meta">${esc(p.status || "Awaiting members")} · Round 1 of ${Number(p.members)}</div><div class="progress"><span style="width:${p.received ? 80 : 0}%"></span></div><dl><dt>Contribution</dt><dd>${esc(p.amount)} XLM</dd><dt>Members</dt><dd>${esc(p.members)}</dd></dl><a class="btn btn-outline" href="/pots/${esc(p.id)}" data-link="/pots/${esc(p.id)}">View Pot</a></article>`;
}

function renderCreate() {
  const memberOptions = Array.from({ length: 8 }, (_, index) => {
    const count = index + 3;
    return `<option value="${count}"${count === 5 ? " selected" : ""}>${count} members</option>`;
  }).join("");
  renderShell(`<main class="page"><div class="shell"><div class="page-heading"><div><span class="prototype-label">LOCAL DEMO — no blockchain transaction</span><h1>Create a pot</h1><p>Set up your savings circle and define the contribution amount.</p></div></div><div class="form-layout"><form class="form-card" id="createForm"><div class="field"><label for="potName">Pot name</label><input id="potName" name="potName" required maxlength="50" placeholder="Enter pot name"><small>Choose a name that helps members identify your pot.</small></div><div class="field"><label for="amount">Contribution amount (XLM)</label><input id="amount" name="amount" type="number" min="1" step="0.0000001" required placeholder="Enter amount"><small>The fixed amount each member contributes per round.</small></div><div class="field"><label for="members">Number of members</label><select id="members" name="members" required>${memberOptions}</select><small>Choose 3–10 members, including you as the pot creator.</small></div><div class="field"><label>Asset</label><input value="XLM" disabled></div><div class="notice"><strong>How your pot works</strong><ul><li>You are the first member and first payout recipient.</li><li>Other members receive payouts in the order they join.</li><li>All configured members must join before the first round begins.</li></ul></div><br><button class="btn btn-primary" type="submit">Review & Create (Demo)</button> <button class="btn btn-outline" type="button" data-action="cancel">Cancel</button></form><aside class="summary"><h3>Pot summary</h3><div class="summary-row"><span>Contribution</span><strong id="summaryAmount">— XLM</strong></div><div class="summary-row"><span>Members</span><strong id="summaryMembers">5</strong></div><div class="summary-row"><span>Rounds</span><strong id="summaryRounds">5</strong></div><div class="summary-row"><span>Payout / round</span><strong id="summaryPayout">— XLM</strong></div><p><small>Calculations exclude applicable network fees. Contract limits and precision require verification.</small></p></aside></div></div></main>`);
  bindGlobalActions();
  const form = document.querySelector("#createForm");
  const update = () => {
    const amount = Number(form.amount.value || 0);
    const members = Number(form.members.value);
    document.querySelector("#summaryAmount").textContent = `${amount || "—"} XLM`;
    document.querySelector("#summaryMembers").textContent = members;
    document.querySelector("#summaryRounds").textContent = members;
    document.querySelector("#summaryPayout").textContent = amount ? `${amount * members} XLM` : "— XLM";
  };
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  form.onsubmit = event => {
    event.preventDefault();
    if (!state.wallet) {
      toast("Real wallet integration is unavailable. This demo is stored locally.");
    }
    const data = new FormData(form);
    const id = `GT-DEMO-${Math.floor(1000 + Math.random()*9000)}`;
    const pot = { id, name: data.get("potName"), amount: data.get("amount"), members: data.get("members"), status:"Awaiting members" };
    const pots = demoPots(); pots.push(pot); localStorage.setItem("gtpot-demo-pots", JSON.stringify(pots));
    navigate(`/pots/${id}`);
  };
  document.querySelector('[data-action="cancel"]').onclick = () => navigate("/pots");
}

function renderJoin() {
  const params = new URLSearchParams(location.search);
  renderShell(`<main class="page"><div class="shell" style="max-width:720px"><div class="page-heading"><div><span class="prototype-label">LOCAL DEMO — no on-chain join</span><h1>Join a pot</h1><p>Enter a Pot ID or invitation link to review the savings pot before joining.</p></div></div><form class="form-card" id="joinForm"><div class="field"><label for="joinId">Pot ID or invitation link</label><input id="joinId" name="joinId" required value="${esc(params.get("potId") || "")}" placeholder="Enter Pot ID or invitation link"></div><div class="join-agreement"><strong>Required agreement</strong><label><input type="checkbox" id="termsAcceptance" name="termsAccepted"> I accept the <a href="/terms" target="_blank" rel="noopener">Terms of Use</a>.</label><label><input type="checkbox" id="riskAcceptance" name="riskAccepted"> I acknowledge the <a href="/risk-disclosure" target="_blank" rel="noopener">Risk Disclosure</a>.</label><p>Terms and Risk acknowledgement are required before joining. <a href="/privacy" target="_blank" rel="noopener">Review the Privacy Policy</a>.</p></div><button class="btn btn-primary" type="submit">View Pot</button></form></div></main>`);
  document.querySelector("#joinForm").addEventListener("submit", async event => {
    event.preventDefault();
    const id = new FormData(event.currentTarget).get("joinId").trim();
    if (!id) return;
    const termsAccepted = document.querySelector("#termsAcceptance").checked;
    const riskAccepted = document.querySelector("#riskAcceptance").checked;
    if (!termsAccepted || !riskAccepted) {
      toast("Accept the Terms and acknowledge the Risk Disclosure to continue.");
      return;
    }
    if (!state.wallet) {
      openWalletModal();
      toast("Connect and authenticate your wallet before joining.");
      return;
    }
    const match = id.match(/(?:potId=)([^&]+)/);
    const potId = match ? match[1] : id;
    try {
      const response = await fetch("/api/legal/accept", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ potId, termsAccepted: true, riskAccepted: true })
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        toast(result.error || "Acceptance could not be recorded.");
        return;
      }
    } catch (_) {
      toast("Acceptance could not be recorded. Please try again.");
      return;
    }
    navigate(`/pots/${encodeURIComponent(potId)}`);
  });
}

function renderPot(id) {
  const pots = demoPots();
  const pot = pots.find(p => p.id === id) || { id: id || "Unknown", name:"Pot preview", amount:"10", members:"5", status:"Demo preview" };
  renderShell(`<main class="page"><div class="shell"><div class="page-heading"><div><span class="prototype-label">DEMO · No live contract data</span><h1>${esc(pot.name)}</h1><p>Pot ID ${esc(pot.id)} · XLM · Stellar Testnet</p></div><a class="btn btn-outline" href="/pots" data-link="/pots">Back to My Pots</a></div><div class="notice"><strong>${esc(pot.status)}</strong> · Waiting for all members to join before the savings cycle can begin.</div><div class="pot-grid" style="margin-top:24px"><article class="pot-card"><h3>Round progress</h3><p>Round 1 of ${esc(pot.members)}</p><div class="progress"><span style="width:0"></span></div><dl><dt>Contribution</dt><dd>${esc(pot.amount)} XLM</dd><dt>Pot balance</dt><dd>0 XLM</dd></dl></article><article class="pot-card"><h3>Payout order</h3><ol><li>Creator (you)</li><li>Members join sequentially</li></ol><p class="pot-card-meta">Order locks when the savings cycle begins.</p></article></div><div class="form-card" style="margin-top:24px"><h3>Members</h3><div class="pot-card-meta">Members and transactions will appear here from the verified Stellar/Soroban integration. No live transaction is available in this build.</div></div></div></main>`);
}

function renderLearn() {
  renderShell(`<main class="page"><div class="shell"><div class="page-heading"><div><h1>Learn GTpot</h1><p>Understand group savings, contributions and Stellar Testnet.</p></div></div><div class="learn-grid"><nav class="learn-nav">
    <a href="#about" data-learn-nav>About</a><a href="#contributions" data-learn-nav>Contributions</a><a href="#payouts" data-learn-nav>Payouts</a><a href="#stellar" data-learn-nav>Stellar</a><a href="#varial-wallet" data-learn-nav>Varial Wallet</a><a href="#testnet" data-learn-nav>Testnet</a><a href="#support" data-learn-nav>Support</a>
  </nav><div>
    <section class="learn-section" id="about" data-learn-section><h2>About</h2><p>GTpot is a prototype for a rotating savings application. The current pot creation and joining screens are local demos; live contribution status, payouts and cycle data are not available.</p></section>
    <section class="learn-section" id="contributions" data-learn-section><h2>Contributions</h2><p>Each member contributes the same fixed amount during each round.</p></section>
    <section class="learn-section" id="payouts" data-learn-section><h2>Payouts</h2><p>Payout order is sequential. Pot creator receives the first payout, followed by members in joining order. Payout eligibility requires all required contributions for the active round.</p></section>
    <section class="learn-section" id="stellar" data-learn-section><h2>Stellar</h2><p>Wallet authentication uses Stellar Testnet. The current build has no deployed financial contract and does not submit pot contributions or payouts.</p></section>
    <section class="learn-section" id="varial-wallet" data-learn-section><h2>Varial Wallet</h2><p>GTpot supports Varial (formerly Freighter) wallets.</p></section>
    <section class="learn-section" id="testnet" data-learn-section><h2>Testnet</h2><p>Wallet authentication is configured for Stellar Testnet. Testnet XLM has no real value. Pot and payout flows remain local demos.</p></section>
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
    ["Local storage", "<p>The website may store local demo pot preview data in browser local storage. It is not the authority for identity or financial state.</p>"],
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
    ["Local storage", "<p>Local demo pot preview data may be stored in browser local storage. It is not authoritative identity or financial data.</p>"],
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
