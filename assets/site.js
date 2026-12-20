// Parsed Agendas: one script for every public page. Each part runs only if its elements are on the page.
(() => {
  // ---- Settings: change these, not the code below ----
  const CONFIG = {
    form: {
      // Google Form "formResponse" endpoint and its entry IDs
      post: "https://docs.google.com/forms/d/e/1FAIpQLSdPbuufCyePTsplJBDCMp1CvSuCG_9jRkvSFVKqCzBtZwR5yQ/formResponse",
      fields: {name:"entry.93815623", email:"entry.2124763340", role:"entry.1105264226", keep:"entry.147819988", pay:"entry.2016127337"}
    },
    // Terms agreement record.
    termsVersion: "2026-11-20",
    termsEntryVersion: "entry.702277660",    // form question "Terms version" (required)
    termsEntryAgreedAt: "entry.1109136372",  // form question "Agreed at" (required)
    // Plan picked in the reserve step: Form question "Which plan?". Every reservation sends it; Send is blocked until a plan is picked.
    tierEntry: "entry.1509073239",
    // The Form's "Which plan?" options. These must match the Form's option text exactly, character for character.
    plans: {founding: "Founding Member ($149/mo)", alerts: "Docket Alerts ($49/mo)"},
    // Preview copies run inside a frame that can't reach Google. Set to true to force sending anyway.
    forceLive: false,
    foundingSpots: 20,
    foundingReserved: 0,      // Founding spots already claimed; used when the live count below is empty or unreachable
    // Live count: a URL returning JSON {"founding": N} (count only, no names/emails). Empty = use foundingReserved.
    // Until the script returns "founding", the page falls back to its older {"reserved": N} (all rows, so it can over-count).
    foundingCountUrl: "https://script.google.com/macros/s/AKfycbwwjWVOzv7TlXx0Ivul9NQhGEUZjD5EPWjPA_cbHlW35aWQD6Kh8wUrdMPkGJM2qKBf/exec", // Muse SEAT-COUNTER-1, deployed 10/18 2:40am
    mouseFirstPeekDelay: 1600,
    mousePeekMs: [3000, 5000],
    // Old one-page anchors that now live on their own pages (so old links still land somewhere sensible).
    movedAnchors: {pricing: "pricing/", machine: "how-it-works/", seq: "how-it-works/", sample: "sample/"},
    // "How it works" diagram. Layers run top (the county PDF) to bottom (the Brief).
    // Every sentence here must stay true of the live pipeline; change the copy when the pipeline changes.
    machine: {
      startTurnDeg: -38, maxGapPx: 26, fanPerLayer: 0.42, dragDegPerPx: 0.35, runStepMs: 700, autoOpenTo: 70, autoOpenMs: 1400, autoRunDelayMs: 500, autoStartRatio: 0.45,
      parts: [
        {name:"The county’s own PDF", does:"It starts with the agenda PDFs Greenville County publishes for the Planning Commission, the Board of Zoning Appeals and the Subdivision Advisory Committee.", trust:"Nothing comes from a third-party feed or a listing site. Every line in the Brief links back to the exact county PDF it came from."},
        {name:"Nightly check", does:"Every night, the system visits each board’s agenda page and looks for anything new.", trust:"A ledger records every PDF already read, so a new agenda gets picked up and an old one isn’t counted twice. We also re-check agendas and note revisions."},
        {name:"The reader", does:"An AI model reads each agenda and pulls out the docket number, the address, the type of request, the tax map number and the meeting date.", trust:"It copies what’s printed. If an agenda doesn’t print an address, the field stays blank. Nothing is guessed or filled in."},
        {name:"Guardrails", does:"Every record has to pass rules before it’s saved.", trust:"A record with no docket number and no tax map number is refused. Practice data used for testing is locked out of the live system."},
        {name:"Hand checks", does:"People compare saved records against the original county PDFs, line by line.", trust:"Before launch, a sample of 21 records was checked by hand against the PDFs, and all 21 matched. After that, the system ran three nights in a row with zero errors in October 2026."},
        {name:"Health monitor", does:"Each nightly run reports how many agendas it found, read and saved.", trust:"If a run fails, or finds agendas but saves nothing, it’s flagged in the run report. Same-morning phone alerts are being hardened now."},
        {name:"The Brief", does:"What comes out is a clean list with the docket number, the address as printed, the type of request, the meeting date and a link to the PDF.", trust:"Every line carries its source link, so you can check any item against the county’s own document in one tap."}
      ]
    }
  };

  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const framed = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
  const PREVIEW = framed && !CONFIG.forceLive;

  // ---- old anchors on the home page: send them to the page that now holds that content ----
  if ($("join")) {
    const h = location.hash.replace("#", "");
    if (CONFIG.movedAnchors[h]) location.replace(CONFIG.movedAnchors[h]);
  }

  // ---- drummer mouse: peeks over its ledge on load; a tap plays a drumroll ----
  (() => {
    const mouse = $("mouse"); if (!mouse) return;
    let hideT = null;
    const [minMs, maxMs] = CONFIG.mousePeekMs;
    const peek = () => { mouse.classList.add("peek"); clearTimeout(hideT); hideT = setTimeout(() => mouse.classList.remove("peek"), minMs + Math.random() * (maxMs - minMs)); };
    if (!reduce) setTimeout(peek, CONFIG.mouseFirstPeekDelay);
    mouse.addEventListener("pointerenter", e => { if (e.pointerType === "mouse" || e.pointerType === "pen") peek(); });
    mouse.addEventListener("click", () => {
      peek(); if (reduce) return;
      mouse.classList.remove("drum"); void mouse.offsetWidth; mouse.classList.add("drum");
      setTimeout(() => mouse.classList.remove("drum"), 750);
    });
  })();

  // ---- founding seats: the live count drives the pricing card and the plan picker ----
  let foundingFull = false;
  const fr = $("tier-founding"), fa = $("tier-alerts");
  if (fr) fr.value = CONFIG.plans.founding;
  if (fa) fa.value = CONFIG.plans.alerts;
  const seats = $("seats");
  if (seats) for (let i = 0; i < CONFIG.foundingSpots; i++) seats.appendChild(el("i"));
  function showSeats(reserved) {
    const total = CONFIG.foundingSpots;
    const taken = Math.max(0, Math.min(total, Math.floor(Number(reserved) || 0)));
    const left = total - taken;
    foundingFull = left <= 0;
    if (seats) [...seats.children].forEach((s, i) => s.classList.toggle("taken", i < taken));
    const sl = $("seats-left");
    if (sl) sl.textContent = left > 0 ? `${left} of ${total} founding spots are still open.` : `All ${total} founding spots are taken.`;
    const claim = $("claim-founding"), fine = $("claim-founding-fine"), full = $("founding-full");
    if (claim) claim.hidden = foundingFull;
    if (fine) fine.hidden = foundingFull;
    if (full) { full.hidden = !foundingFull; full.textContent = foundingFull ? "We’re no longer taking Founding Member reservations. Docket Alerts is still open at $49 a month." : ""; }
    if (fr) {
      if (foundingFull && fr.checked) fr.checked = false;
      fr.disabled = foundingFull;
      const tf = $("tier-full");
      if (tf) { tf.hidden = !foundingFull; tf.textContent = foundingFull ? `All ${total} founding spots are taken. Pick Docket Alerts to reserve a spot.` : ""; }
    }
  }
  if (seats || fr) {
    showSeats(CONFIG.foundingReserved);
    if (CONFIG.foundingCountUrl) {
      fetch(CONFIG.foundingCountUrl, {cache: "no-store"}).then(r => r.ok ? r.json() : null)
        .then(j => {
          if (!j) return;
          const n = j.founding != null ? j.founding : j.reserved; // "founding" = Founding rows only; "reserved" = older script
          if (n != null && n !== "" && Number.isFinite(Number(n))) showSeats(n);
        }).catch(() => {});
    }
  }

  // ---- the pipeline diagram ----
  (() => {
    const M = CONFIG.machine, rig = $("rig"), stage = $("mach-stage"), mach = $("mach");
    if (!rig) return;
    const P = M.parts, n = P.length;
    let cur = 0, rz = M.startTurnDeg, running = false;
    const slabs = P.map((p, i) => {
      const s = el("div","slab"); s.dataset.i = i;
      const top = el("i","tp"); top.append(el("s",null,String(i+1)), el("b",null,p.name));
      s.append(top, el("i","sd sn"), el("i","sd ss"), el("i","sd se"), el("i","sd sw"));
      s.setAttribute("role","button"); s.tabIndex = 0; s.setAttribute("aria-label", `Layer ${i+1}: ${p.name}`);
      s.addEventListener("click", e => { e.stopPropagation(); show(i); });
      s.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); show(i); } });
      rig.append(s); return s;
    });
    const pkt = el("div","pkt"); pkt.append(el("i",null,"PDF")); rig.append(pkt);
    const pull = { value: 0 };
    const css = k => parseFloat(getComputedStyle(rig).getPropertyValue(k)) || 0;
    const gap = () => css("--t") + 2 + (M.maxGapPx * pull.value / 100);
    const step = () => css("--s") * M.fanPerLayer * (0.25 + 0.75 * pull.value / 100);
    function layout() {
      const g = gap(), d = step();
      slabs.forEach((s, i) => { s.style.setProperty("--z", ((n - 1 - i) * g) + "px"); s.style.setProperty("--y", (i * d) + "px"); s.style.setProperty("--x", (-i * d * 0.35) + "px"); });
    }
    let fitT = null;
    function fit() {
      clearTimeout(fitT);
      fitT = setTimeout(() => {
        const st = stage.getBoundingClientRect(); let t = 1e9, l = 1e9, b = -1e9, r = -1e9;
        slabs.forEach(s => { const q = s.querySelector(".tp").getBoundingClientRect(); t = Math.min(t,q.top); l = Math.min(l,q.left); b = Math.max(b,q.bottom); r = Math.max(r,q.right); });
        const dy = (st.top + st.height / 2) - (t + b) / 2, dx = (st.left + st.width / 2) - (l + r) / 2;
        rig.style.setProperty("--lift", (css("--lift") + dy) + "px"); rig.style.setProperty("--shx", (css("--shx") + dx) + "px");
      }, reduce ? 0 : 750);
    }
    function show(i) {
      cur = (i + n) % n; const p = P[cur];
      slabs.forEach((s, j) => s.classList.toggle("on", j === cur));
      $("mach-step").textContent = `Layer ${cur+1} of ${n}`;
      $("mach-h").textContent = p.name; $("mach-does").textContent = p.does; $("mach-trust").textContent = p.trust;
    }
    addEventListener("resize", fit);
    $("mach-labels").addEventListener("click", e => { const on = e.currentTarget.getAttribute("aria-pressed") !== "true"; e.currentTarget.setAttribute("aria-pressed", on); mach.classList.toggle("nolabels", !on); });
    $("mach-prev").addEventListener("click", () => show(cur - 1));
    $("mach-next").addEventListener("click", () => show(cur + 1));
    let sx = null, srz = 0;
    const setTurn = v => { rz = v; rig.style.setProperty("--rz", rz + "deg"); };
    stage.addEventListener("pointerdown", e => { if (e.target.closest(".slab") && e.pointerType !== "mouse") return; sx = e.clientX; srz = rz; stage.classList.add("drag"); stage.setPointerCapture(e.pointerId); });
    stage.addEventListener("pointermove", e => { if (sx === null) return; setTurn(srz + (e.clientX - sx) * M.dragDegPerPx); });
    const end = () => { if (sx !== null) fit(); sx = null; stage.classList.remove("drag"); };
    stage.addEventListener("pointerup", end); stage.addEventListener("pointercancel", end);
    async function runAgenda() {
      if (running) return; running = true;
      const g = gap(), wait = ms => new Promise(r => setTimeout(r, reduce ? 0 : ms));
      pkt.classList.add("go");
      for (let i = 0; i < n; i++) {
        pkt.style.setProperty("--pz", ((n - 1 - i) * g + 40) + "px"); pkt.style.setProperty("--py", (i * step()) + "px"); pkt.style.setProperty("--px", (-i * step() * 0.35) + "px");
        pkt.style.transition = reduce ? "none" : `transform ${M.runStepMs}ms var(--ease), opacity .3s`;
        await wait(M.runStepMs * 0.6); show(i); await wait(M.runStepMs);
      }
      pkt.classList.remove("go"); running = false;
    }
    $("mach-run").addEventListener("click", runAgenda);
    function autoOpen() {
      const to = M.autoOpenTo, ms = reduce ? 0 : M.autoOpenMs, t0 = performance.now();
      return new Promise(res => {
        const tick = now => { const k = ms ? Math.min(1, (now - t0) / ms) : 1, e = 1 - Math.pow(1 - k, 3); pull.value = to * e; layout(); if (k < 1) requestAnimationFrame(tick); else { fit(); res(); } };
        requestAnimationFrame(tick);
      });
    }
    let started = false;
    const go = async () => { if (started) return; started = true; await autoOpen(); await new Promise(r => setTimeout(r, reduce ? 0 : M.autoRunDelayMs)); runAgenda(); };
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { io.disconnect(); go(); } }, { threshold: M.autoStartRatio });
      io.observe(stage);
    } else go();
    setTurn(rz); layout(); show(0); fit();
  })();

  // ---- reservation form (home page only): posts into the Google Form in the background ----
  const email = $("email");
  if (!email) return;
  const msg = $("msg"), F = CONFIG.form.fields;
  const more = $("more"), send = $("send"), done = $("done"), smsg = $("sendmsg");
  let sending = false;

  // A plan picked on another page arrives as ?plan=founding or ?plan=alerts.
  const pickTier = t => { const r = $("tier-" + t); if (r && !r.disabled) r.checked = true; };
  const wanted = new URLSearchParams(location.search).get("plan");
  if (wanted === "founding" || wanted === "alerts") pickTier(wanted);

  // Buttons on this page that jump to the form (and may pick a plan).
  document.querySelectorAll(".js-join").forEach(b => b.addEventListener("click", e => {
    e.preventDefault();
    if (b.dataset.tier) pickTier(b.dataset.tier);
    $("join").scrollIntoView({behavior: reduce ? "auto" : "smooth", block: "start"});
    setTimeout(() => email.focus({preventScroll: true}), reduce ? 0 : 450);
  }));

  const val = id => $(id).value.trim();
  const pick = n => (document.querySelector(`input[name="${n}"]:checked`) || {}).value || "";
  const okEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  const agree = $("agree"), reserveBtn = $("reserve");
  let agreedAt = "";
  const isoLocal = d => { const p = n => String(Math.abs(n)).padStart(2,"0"), o = -d.getTimezoneOffset();
    return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${o >= 0 ? "+" : "-"}${p(Math.trunc(o/60))}:${p(o%60)}`; };
  function syncAgree() {
    const ok = agree.checked;
    agreedAt = ok ? (agreedAt || isoLocal(new Date())) : "";
    if (done.hidden) reserveBtn.disabled = !ok;
    if (!sending) send.disabled = !ok;
  }
  $("ask").addEventListener("submit", e => {
    e.preventDefault(); msg.textContent = "";
    if (!agree.checked) { msg.textContent = "Tick the box to agree to the Terms of Use first."; agree.focus(); return; }
    if (!okEmail(email.value.trim())) { msg.textContent = "Enter an email address like name@firm.com."; email.focus(); return; }
    if (!done.hidden) return;
    more.hidden = false;
    $("f-name").focus({preventScroll:true});
    more.scrollIntoView({block:"nearest", behavior: reduce ? "auto" : "smooth"});
  });
  function finish(v) {
    $("done-email").textContent = v;
    if (pick("tier") === CONFIG.plans.alerts) { $("done-h").textContent = "You’re on the list."; $("done-rate").textContent = "Your Docket Alerts spot at $49 a month is held."; }
    $("preview-note").hidden = !PREVIEW;
    more.hidden = true; done.hidden = false; done.focus({preventScroll:true});
    reserveBtn.textContent = "Reserved"; reserveBtn.disabled = true;
    email.readOnly = true; agree.disabled = true;
  }
  send.addEventListener("click", async () => {
    if (sending) return;
    const v = email.value.trim();
    if (!okEmail(v)) { smsg.textContent = "Add a valid email at the top first."; email.focus(); return; }
    if (!agree.checked) { smsg.textContent = "Tick the box at the top to agree to the Terms of Use first."; agree.focus(); return; }
    // Never guess a plan: the visitor must pick one, and a full Founding plan can't be picked.
    const plan = pick("tier");
    if (plan !== CONFIG.plans.founding && plan !== CONFIG.plans.alerts) { smsg.textContent = "Pick a plan first: Docket Alerts or Founding Member."; $("tier-alerts").focus(); return; }
    if (plan === CONFIG.plans.founding && foundingFull) { smsg.textContent = "All founding spots are taken. Pick Docket Alerts to reserve a spot."; $("tier-alerts").focus(); return; }
    smsg.textContent = "";
    if (PREVIEW) { finish(v); return; }
    const body = new URLSearchParams();
    body.set(F.email, v);
    if (val("f-name")) body.set(F.name, val("f-name"));
    if (pick("role")) body.set(F.role, pick("role"));
    if (val("f-keep")) body.set(F.keep, val("f-keep"));
    if (pick("pay")) body.set(F.pay, pick("pay"));
    body.set(CONFIG.tierEntry, plan);
    if (CONFIG.termsEntryVersion && CONFIG.termsEntryAgreedAt) { body.set(CONFIG.termsEntryVersion, CONFIG.termsVersion); body.set(CONFIG.termsEntryAgreedAt, agreedAt || isoLocal(new Date())); }
    sending = true; send.disabled = true;
    const label = send.innerHTML; send.innerHTML = '<span class="spin" aria-hidden="true"></span>Sending…';
    try {
      // Google doesn't let another site read its reply, so a completed request counts as sent.
      await fetch(CONFIG.form.post, {method:"POST", mode:"no-cors", headers:{"Content-Type":"application/x-www-form-urlencoded"}, body: body.toString()});
      finish(v);
    } catch (err) {
      smsg.textContent = "That didn’t go through. Check your connection and tap Send again.";
      send.disabled = false; send.innerHTML = label;
    } finally { sending = false; syncAgree(); }
  });
  agree.addEventListener("change", syncAgree);
  email.addEventListener("keydown", e => { if (e.key === "Enter" && !agree.checked && done.hidden) { e.preventDefault(); msg.textContent = "Tick the box to agree to the Terms of Use first."; } });
  syncAgree();
})();
