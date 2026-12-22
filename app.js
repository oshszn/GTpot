const app = document.getElementById("app");

const state = {
  wallet: null,
  moreOpen: false,
  mobileOpen: false,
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
  else if (path === "/terms") renderLegal("Terms", "Terms are subject to legal review.");
  else if (path === "/privacy") renderLegal("Privacy", "Privacy terms are subject to legal review.");
  else renderNotFound();
}

function navigate(path) {
  history.pushState({}, "", path);
  fetch("/api/me", { credentials:"include" })
    .then(response => response.ok ? response.json() : null)
    .then(session => {
      state.wallet = session?.authenticated ? session.address : null;
    })
    .finally(route);
}

document.addEventListener("click", event => {
  const link = event.target.closest("[data-link]");
  if (link) {
    event.preventDefault();
    navigate(link.dataset.link);
  }
});
window.addEventListener("popstate", route);

function header() {
  const shortAddress = state.wallet ? `${state.wallet.slice(0,4)}…${state.wallet.slice(-4)}` : "Connect Wallet";
  const profile = state.wallet ? '<button class="profile" title="Wallet profile" data-action="profile">G</button>' : "";
  const walletButton = `<button class="btn ${state.wallet ? "wallet-connected" : "btn-outline"}" ${state.wallet ? 'data-action="profile"' : 'data-action="connect"' }>${shortAddress}</button>`;
  const profilePopup = state.wallet ? '<div class="profile-popup" id="profilePopup" hidden><div>GTpot account</div><strong>' + esc(shortAddress) + '</strong><button type="button" data-action="logout">Log out</button></div>' : "";
  return `<header class="topbar ${state.mobileOpen ? "menu-open" : ""}">
    <div class="shell nav">
      <a class="brand" href="/" data-link="/"><img src="${logoWhite}" alt=""> <span>GTpot</span></a>
      <nav class="nav-links" aria-label="Primary">
        <a href="/" data-link="/">Home</a><a href="/pots" data-link="/pots">Pots</a><a href="/learn" data-link="/learn">Learn</a>
        <div class="more-wrap ${state.moreOpen ? "open" : ""}">
          <button data-action="more">More <span aria-hidden="true">⌄</span></button>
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
      <button class="mobile-toggle" data-action="mobile" aria-label="Open navigation">☰</button>
      <nav class="mobile-menu" aria-label="Mobile">
        <a href="/" data-link="/">Home</a><a href="/pots" data-link="/pots">Pots</a><a href="/learn" data-link="/learn">Learn</a>
        <a href="/learn#about" data-link="/learn#about">About</a><a href="/learn#faq" data-link="/learn#faq">FAQ</a>
        ${state.wallet ? '<button data-action="disconnect">Disconnect Wallet</button>' : '<button data-action="connect">Connect Wallet</button>'}
      </nav>
    </div>
  </header>`;
}

function footer() {
  return `<footer class="footer">
    <div class="shell">
      <div class="footer-grid">
        <div><a class="brand" href="/" data-link="/"><img src="${logoWhite}" alt=""> <span>GTpot</span></a><p>Group savings made simple with GTpot.</p></div>
        <div><h4>Product</h4><div class="footer-links"><a href="/pots" data-link="/pots">Pots</a><a href="/pots/create" data-link="/pots/create">Create Pot</a><a href="/pots/join" data-link="/pots/join">Join Pot</a></div></div>
        <div><h4>Learn</h4><div class="footer-links"><a href="/learn#how-it-works" data-link="/learn#how-it-works">How It Works</a><a href="/learn#contributions" data-link="/learn#contributions">Contributions</a><a href="/learn#payouts" data-link="/learn#payouts">Payouts</a></div></div>
        <div><h4>Resources</h4><div class="footer-links"><a href="/learn#faq" data-link="/learn#faq">FAQ</a><span>Terms of Service</span><span>Privacy Policy</span></div></div>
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
    fetch("/api/me", { credentials:"include" })
      .then(response => response.ok ? response.json() : null)
      .then(session => {
        state.wallet = session?.authenticated ? session.address : null;
      })
      .catch(() => { state.wallet = null; })
      .finally(route);
  }
  if (action === "mobile") {
    state.mobileOpen = !state.mobileOpen;
    fetch("/api/me", { credentials:"include" })
      .then(response => response.ok ? response.json() : null)
      .then(session => {
        state.wallet = session?.authenticated ? session.address : null;
      })
      .catch(() => { state.wallet = null; })
      .finally(route);
  }
  if (action === "connect") connectWallet();
  if (action === "close-wallet") closeWalletModal();
  if (action === "wallet-options") {
    const options = document.querySelector("#walletOptions");
    if (options) options.hidden = !options.hidden;
  }
  if (action === "disconnect") {
    state.wallet = null;
    toast("Wallet disconnected");
    fetch("/api/me", { credentials:"include" })
      .then(response => response.ok ? response.json() : null)
      .then(session => {
        state.wallet = session?.authenticated ? session.address : null;
      })
      .catch(() => { state.wallet = null; })
      .finally(route);
  }
  if (action === "profile") {
    const popup = document.querySelector("#profilePopup");
    if (popup) popup.hidden = !popup.hidden;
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
  await fetch("/api/auth/logout", { method:"POST", credentials:"include" }).catch(() => {});
  state.wallet = null;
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
  modal.hidden = false;
  document.body.classList.add("modal-open");
  const status = document.querySelector("#walletModalStatus");
  status.classList.remove("error");
  status.textContent = "Detecting supported Stellar wallets…";
  try {
    await getStellarKit();
    const varial = stellarKitModules.find(module => module.productId === "varial");
    const available = varial ? await varial.isAvailable().catch(() => false) : false;
    document.querySelector("#varialStatus").textContent = available ? "Installed" : "";
    if (varial?.productIcon) document.querySelector("#varialIcon").src = varial.productIcon;
    status.textContent = "";
    const options = document.querySelector("#walletOptions");
    options.innerHTML = stellarKitModules
      .filter(module => ["xbull", "lobstr", "albedo"].includes(module.productId))
      .map(module => `<button type="button" data-wallet="${module.productId}"><span class="wallet-name">${module.productIcon ? `<img src="${module.productIcon}" alt="">` : ""}<span>${module.productName}</span></span></button>`)
      .join("");
    bindWalletModal();
  } catch (error) {
    status.classList.add("error");
    status.textContent = "Wallet services could not be loaded. Please try again.";
  }
}

function closeWalletModal() {
  const modal = document.querySelector("#walletModal");
  if (modal) modal.hidden = true;
  document.body.classList.remove("modal-open");
}

function bindWalletModal() {
  document.querySelectorAll("[data-wallet]").forEach(button => {
    button.addEventListener("click", () => connectWalletProvider(button.dataset.wallet));
  });
}

async function connectWalletProvider(providerId) {
  if (walletRequestPending) return;
  walletRequestPending = true;
  const status = document.querySelector("#walletModalStatus");
  status.classList.remove("error");
  status.textContent = "Waiting for wallet confirmation…";
  try {
    const kit = await getStellarKit();
    const module = stellarKitModules.find(item => item.productId === providerId);
    if (!module) throw new Error("This wallet provider is not available.");
    let available = await module.isAvailable().catch(() => false);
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
    await verifyResponse.json();
    state.wallet = result.address;
    closeWalletModal();
    toast("Wallet connected");
    route();
  } catch (error) {
    const message = error?.message || "Wallet connection could not be completed.";
    status.classList.add("error");
    status.textContent = /closed|reject|cancel/i.test(message) ? "Wallet request was cancelled." : "Couldn't connect. Please try again.";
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
        <button type="button" data-action="close-wallet" aria-label="Close wallet dialog">×</button>
      </div>
      <h2 id="walletModalTitle">Connect with GTpot</h2>
      <div id="walletModalStatus" class="wallet-modal-status" role="status"></div>
      <button class="wallet-primary" type="button" data-wallet="varial">
        <span class="wallet-name"><img id="varialIcon" alt="" src=""><span>Varial</span></span><small id="varialStatus"></small>
      </button>
      <button class="wallet-options-toggle" type="button" data-action="wallet-options">More wallet options <span>⌄</span></button>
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
        <p class="hero-desc">Group savings made simple and accessible with GTpot. Powered by Stellar.</p>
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
      <h2>Group savings made simple.</h2>
      <p class="statistics-subtitle">Every contribution payout and transaction record powered by Stellar.</p>
      <div class="statistics-grid">
        <div class="stat"><strong>100%</strong><span>CONTRIBUTIONS</span><small>RECORDED ON-CHAIN</small></div>
        <div class="stat"><strong>1 / 1</strong><span>PAYOUT ROTATION</span><small>ONE PAYOUT PER MEMBER PER CYCLE</small></div>
        <div class="stat"><strong>1 : 1</strong><span>FIXED CONTRIBUTION</span><small>SAME AMOUNT FOR EVERY MEMBER EVERY ROUND</small></div>
        <div class="stat"><strong>1+</strong><span>SUPPORTED ASSETS</span><small>XLM ON STELLAR</small></div>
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
    ["Why use GTpot?", "Fixed contributions and a defined payout order with on-chain records help keep your savings circle clear and organised."]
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
    ["What is GTpot?", "GTpot is a rotating savings platform built on Stellar. Members contribute a fixed amount each round and take turns receiving the full pooled amount until everyone has received their payout."],
    ["How do I create or join a pot?", "Connect your Varial wallet to create a pot and configure its contribution amount. Set the member limit and payout order. To join an existing pot enter the Pot ID or invitation link shared by its creator."],
    ["How are payouts determined?", "Each pot follows a defined payout order. Once every member has contributed for the current round the payout becomes available for the next eligible recipient."],
    ["What happens if a member doesn't contribute?", "The round remains incomplete. The payout cannot proceed until all required contributions are received. GTpot cannot guarantee future contributions. Members should participate with people they trust."],
    ["Does GTpot offer interest or investment returns?", "No. GTpot is designed for rotating group savings and does not generate interest or investment returns."],
  ];
  return `<section class="section" id="faq"><div class="shell faq"><div><h2>Frequently Asked Questions</h2></div><div>${items.map(([q,a])=>`<div class="faq-item"><button data-faq>${esc(q)} <span>＋</span></button><p>${esc(a)}</p></div>`).join("")}${full ? "" : '<br><a class="btn btn-outline" href="/learn#faq" data-link="/learn#faq">View All FAQs ›</a>'}</div></div></section>`;
}

function renderPots() {
  if (!state.wallet) {
    renderShell(`<main class="pots-sign-in"><div class="pots-sign-in-inner">
      <img class="pots-sign-in-logo" src="${logoWhite}" alt="GTpot">
      <p class="pots-sign-in-tagline">Group savings made simple with GTpot.</p>
      <button class="btn btn-primary pots-sign-in-button" data-action="connect">Sign in</button>
    </div></main>`);
    bindGlobalActions();
    return;
  }
  const pots = demoPots();
  renderShell(`<main class="page"><div class="shell"><div class="page-heading"><div><h1>My Pots</h1><p>Manage your savings pots, track contributions and follow upcoming payouts.</p></div><div><a class="btn btn-primary" href="/pots/create" data-link="/pots/create">＋ Create Pot</a> <a class="btn btn-outline" href="/pots/join" data-link="/pots/join">Join Pot</a></div></div><span class="status-pill">Stellar Testnet</span><div class="tabs"><button class="active">All Pots</button><button>Active</button><button>Completed</button></div>${pots.length ? `<div class="pot-grid">${pots.map(p=>potCard(p)).join("")}</div>` : `<div class="notice"><strong>No pots yet</strong><p>Create your first savings pot or join an existing one using a Pot ID or invitation link.</p></div>`}</div></main>`);
}

function demoPots() {
  try { return JSON.parse(localStorage.getItem("gtpot-demo-pots") || "[]"); } catch (_) { return []; }
}

function potCard(p) {
  return `<article class="pot-card"><h3>${esc(p.name)}</h3><div class="pot-card-meta">${esc(p.status || "Awaiting members")} · Round 1 of ${Number(p.members)}</div><div class="progress"><span style="width:${p.received ? 80 : 0}%"></span></div><dl><dt>Contribution</dt><dd>${esc(p.amount)} XLM</dd><dt>Members</dt><dd>${esc(p.members)}</dd></dl><a class="btn btn-outline" href="/pots/${esc(p.id)}" data-link="/pots/${esc(p.id)}">View Pot</a></article>`;
}

function renderCreate() {
  renderShell(`<main class="page"><div class="shell"><div class="page-heading"><div><span class="prototype-label">LOCAL DEMO — no blockchain transaction</span><h1>Create a pot</h1><p>Set up your savings circle and define the contribution amount.</p></div></div><div class="form-layout"><form class="form-card" id="createForm"><div class="field"><label for="potName">Pot name</label><input id="potName" name="potName" required maxlength="50" placeholder="Enter pot name"><small>Choose a name that helps members identify your pot.</small></div><div class="field"><label for="amount">Contribution amount (XLM)</label><input id="amount" name="amount" type="number" min="1" step="0.0000001" required placeholder="Enter amount"><small>The fixed amount each member contributes per round.</small></div><div class="field"><label for="members">Number of members</label><select id="members" name="members" required><option value="4">4 members</option><option value="5" selected>5 members</option><option value="6">6 members</option></select><small>Includes you as the pot creator.</small></div><div class="field"><label>Asset</label><input value="XLM" disabled></div><div class="notice"><strong>How your pot works</strong><ul><li>You are the first member and first payout recipient.</li><li>Other members receive payouts in the order they join.</li><li>All configured members must join before the first round begins.</li></ul></div><br><button class="btn btn-primary" type="submit">Review & Create (Demo)</button> <button class="btn btn-outline" type="button" data-action="cancel">Cancel</button></form><aside class="summary"><h3>Pot summary</h3><div class="summary-row"><span>Contribution</span><strong id="summaryAmount">— XLM</strong></div><div class="summary-row"><span>Members</span><strong id="summaryMembers">5</strong></div><div class="summary-row"><span>Rounds</span><strong id="summaryRounds">5</strong></div><div class="summary-row"><span>Payout / round</span><strong id="summaryPayout">— XLM</strong></div><p><small>Calculations exclude applicable network fees. Contract limits and precision require verification.</small></p></aside></div></div></main>`);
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
  renderShell(`<main class="page"><div class="shell" style="max-width:720px"><div class="page-heading"><div><span class="prototype-label">LOCAL DEMO — no on-chain join</span><h1>Join a pot</h1><p>Enter a Pot ID or invitation link to review the savings pot before joining.</p></div></div><form class="form-card" id="joinForm"><div class="field"><label for="joinId">Pot ID or invitation link</label><input id="joinId" name="joinId" required value="${esc(params.get("potId") || "")}" placeholder="Enter Pot ID or invitation link"></div><button class="btn btn-primary" type="submit">View Pot</button></form></div></main>`);
  document.querySelector("#joinForm").addEventListener("submit", event => {
    event.preventDefault();
    const id = new FormData(event.currentTarget).get("joinId").trim();
    if (!id) return;
    const match = id.match(/(?:potId=)([^&]+)/);
    navigate(`/pots/${encodeURIComponent(match ? match[1] : id)}`);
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
    <section class="learn-section" id="about" data-learn-section><h2>About</h2><p>GTpot is a rotating savings application for friends. It supports family and community groups. It presents contribution status payout order and cycle progress in one accessible experience.</p></section>
    <section class="learn-section" id="contributions" data-learn-section><h2>Contributions</h2><p>Each member contributes the same fixed amount during each round.</p></section>
    <section class="learn-section" id="payouts" data-learn-section><h2>Payouts</h2><p>Payout order is sequential. The pot creator receives the first payout, followed by members in joining order. Payout eligibility requires all required contributions for the active round.</p></section>
    <section class="learn-section" id="stellar" data-learn-section><h2>Stellar</h2><p>GTpot is built on Stellar, a network for fast, low-cost payments, using XLM on Testnet.</p></section>
    <section class="learn-section" id="varial-wallet" data-learn-section><h2>Varial Wallet</h2><p>GTpot works with Varial (formerly Freighter), a Stellar wallet.</p></section>
    <section class="learn-section" id="testnet" data-learn-section><h2>Testnet</h2><p>GTpot is currently on Testnet. XLM has no real value.</p></section>
    <section class="learn-section" id="support" data-learn-section><h2>Support</h2><p>Need help? Email us at <a href="mailto:support@grouptrustpots.com">support@grouptrustpots.com</a></p></section>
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

function renderLegal(title, text) {
  renderShell(`<main class="page"><div class="shell" style="max-width:760px"><h1>${title}</h1><div class="notice">${text} Production GTpot ${title.toLower()} text requires legal review before publication.</div></main>`);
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
