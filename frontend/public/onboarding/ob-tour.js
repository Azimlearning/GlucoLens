/*
 * ob-tour.js  (azimskill:onboardingv2)  -  dependency-free first-run onboarding, version 2.
 *
 *   1. Welcome carousel: 3 or 4 slides, once per user or browser, replayable.
 *   2. Chaptered tour: one chapter per feature. A chapter opens the feature's page (navigate), waits for its controls to
 *      appear, and lights 2 to 4 of them in turn, inside the page, not only the nav. A step can ask the visitor to press
 *      the real control ("action: 'click'") and moves on when they do.
 *   3. Explore checklist: every chapter with a tick when seen, "Tour this page" for the page you are on, progress on the
 *      launcher pill, "Show the intro again". Progress survives a reload, so a tour that navigates resumes where it was.
 *   4. Canvas apps (Flutter web, games): the app reports a control's rectangle with window.obTourTarget(name, x, y, w, h)
 *      and the script keeps an invisible data-tour anchor over it (references/canvas-apps.md).
 *
 * Use:   <link rel="stylesheet" href="ob-tour.css">
 *        <script>window.OB_CONFIG = { ... }</script>          (see references/guide.md, section 3, for every field)
 *        <script src="ob-tour.js" defer></script>
 * or:    OBTour.init(config) from a bundler; in React/Next call it once in a client component's effect.
 *
 * Keep this file ASCII only: write anything else as a \u escape (a page served without a charset turns it into mojibake).
 */
(function () {
  "use strict";
  if (window.OBTour) return;
  // GlucoLens additions to the skill engine: OBTour.destroy(), scrollBottom (a fixed bottom bar), brand CSS.

  // ------------------------------------------------------------------ config and defaults
  var C = null;
  var reduce = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  function defaults(cfg) {
    var c = Object.assign({
      app: "the app",
      user: "visitor",                 // per signed-in user id, or "visitor" for a public demo
      storageKey: "ob",
      version: 1,                      // bump when the chapters change a lot: old progress is then ignored
      brandSub: "",                    // small line under the app name on the intro ("Hosted demo")
      slides: [],
      chapters: [],                    // [{ id, title, summary, route, steps: [{ target, title, text, action, optional }] }]
      launcher: { label: "Tour", info: null }, // info: { title, lines: [..], links: [{ text, href }] }
      canStart: function () { return true; },   // e.g. not on the sign-in page
      navigate: null,                  // function (route) { router.push(route) }; default: hash or pushState
      onRoute: null,                   // function (route) -> boolean: is this route showing now?
      autoStart: true,
      startDelay: 700,
      targetTimeout: 7000,
      loadFailed: null,                // function () -> boolean: the page shows an error, so a missing target won't come
      settleMs: 350,                   // after a target appears, let the page finish laying out before measuring
      scrollOffset: 0,                 // a fixed header's height, so a scrolled-to target is not under it
      scrollBottom: 0,                 // a fixed bottom bar's height (phones)
      onEvent: function () {}
    }, cfg || {});
    c.navigate = c.navigate || defaultNavigate;
    c.onRoute = c.onRoute || defaultOnRoute;
    return c;
  }
  function defaultNavigate(route) {
    if (!route) return;
    if (route.charAt(0) === "#") { if (location.hash !== route) location.hash = route; return; }
    if (location.pathname + location.search !== route) {
      history.pushState({}, "", route);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
  }
  function defaultOnRoute(route) {
    if (!route) return true;
    if (route.charAt(0) === "#") return (location.hash || "#/") === route || (location.hash || "").indexOf(route + "?") === 0;
    return location.pathname === route;
  }
  function emit(name, detail) { try { C.onEvent(name, detail || {}); } catch (e) { /* never break the tour */ } }

  // ------------------------------------------------------------------ store: per user, localStorage + memory fallback
  var memory = {};
  function key(name) { return C.storageKey + ".v" + C.version + "." + name + "." + C.user; }
  function read(name, fallback) {
    var k = key(name);
    if (k in memory) return memory[k];
    try { var v = window.localStorage.getItem(k); return v == null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
  }
  function write(name, value) {
    var k = key(name);
    memory[k] = value;
    try {
      if (value == null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, JSON.stringify(value));
    } catch (e) { /* the memory copy covers this visit */ }
    refreshLauncher();
  }
  var introSeen = function () { return read("intro", false) === true; };
  var doneList = function () { return read("done", []) || []; };
  function markDone(id) { var d = doneList(); if (d.indexOf(id) < 0) { d.push(id); write("done", d); } }
  // progress: { mode: "all" | "one", chapter: index, step: index } while a tour is running (survives a reload)
  var progress = function () { return read("progress", null); };

  // ------------------------------------------------------------------ helpers
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function button(cls, text, onClick, action) {
    var b = el("button", cls, text);
    b.type = "button";
    if (action) b.setAttribute("data-ob-action", action);
    b.addEventListener("click", onClick);
    return b;
  }
  function focusables(container) {
    return Array.prototype.filter.call(container.querySelectorAll("button:not([disabled]),[href]"), function (n) {
      return n.offsetParent !== null || n === document.activeElement;
    });
  }
  function trap(container, e) {
    if (e.key !== "Tab") return;
    var f = focusables(container);
    if (!f.length) { e.preventDefault(); return; }
    var first = f[0], last = f[f.length - 1], active = document.activeElement;
    var inside = container.contains(active) && active !== container;
    if (e.shiftKey && (!inside || active === first)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (!inside || active === last)) { e.preventDefault(); first.focus(); }
  }
  var live = null;
  function announce(text) { if (live) { live.textContent = ""; setTimeout(function () { live.textContent = text; }, 30); } }

  // ------------------------------------------------------------------ targets
  // data-tour="<name>" on real elements, or anchors reported by a canvas app. A step's target may be a list
  // (["nav-finder", "menu"]): the first one visible on this screen wins, so one tour serves desktop and phone.
  var anchors = {};
  window.obTourTarget = function (name, x, y, w, h) {
    var a = anchors[name];
    if (!(w > 0 && h > 0)) { if (a && a.parentNode) a.parentNode.removeChild(a); delete anchors[name]; return; }
    if (!a) {
      a = anchors[name] = document.createElement("div");
      a.className = "ob-anchor";
      a.setAttribute("data-tour", name);
      a.setAttribute("aria-hidden", "true");
      document.body.appendChild(a);
    }
    a.style.cssText = "position:fixed;pointer-events:none;left:" + x + "px;top:" + y + "px;width:" + w + "px;height:" + h + "px";
  };
  function visible(node) {
    var r = node.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    var cs = window.getComputedStyle(node);
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) return false;
    // At least half inside the window horizontally (off-canvas drawers and clipped nav rows are not "on screen").
    var visW = Math.min(r.right, window.innerWidth) - Math.max(r.left, 0);
    return visW >= r.width * 0.5;
  }
  function find(target) {
    var names = Array.isArray(target) ? target : [target];
    for (var i = 0; i < names.length; i++) {
      var list = document.querySelectorAll('[data-tour="' + names[i] + '"]');
      for (var k = 0; k < list.length; k++) if (visible(list[k])) return list[k];
    }
    return null;
  }
  // Wait for a target: MutationObserver for DOM apps, plus a light poll for anchors and late layout. Never hangs:
  // after `ms` it resolves null and the step is skipped (and recorded), so a missing control cannot trap the visitor.
  function waitFor(target, ms, cb) {
    var done = false, mo = null, timer = null, poll = null;
    function finish(node) {
      if (done) return;
      done = true;
      if (mo) mo.disconnect();
      clearTimeout(timer);
      clearInterval(poll);
      cb(node);
    }
    var failedChecks = 0;
    function check() { var n = find(target); if (n) finish(n); }
    function pollOnce() {
      check();
      if (done || !C.loadFailed) return;
      // Seen on two polls in a row, so an error that is already being retried doesn't count.
      failedChecks = C.loadFailed() ? failedChecks + 1 : 0;
      if (failedChecks >= 2) finish(null);
    }
    check();
    if (done) return function () {};
    if (window.MutationObserver) {
      mo = new MutationObserver(check);
      mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-tour", "style", "class", "hidden"] });
    }
    poll = setInterval(pollOnce, 200);
    timer = setTimeout(function () { finish(null); }, ms);
    return function () { done = true; if (mo) mo.disconnect(); clearTimeout(timer); clearInterval(poll); };
  }

  // ------------------------------------------------------------------ overlay root, keys, cleanup
  var root = null, keyHandler = null, lastFocus = null, cleanups = [];
  function openRoot(kind) {
    close();
    lastFocus = document.activeElement;
    root = el("div", "ob-root ob-" + kind);
    root.setAttribute("data-onboarding", kind);
    document.body.appendChild(root);
    return root;
  }
  function listenKeys(handler) {
    keyHandler = function (e) {
      handler(e);
      // Canvas apps (Flutter) listen for keys on the window: while our dialog is open, the keys are ours.
      if (e.key === "Escape" || e.key === "Tab" || e.key === "ArrowLeft" || e.key === "ArrowRight") e.stopPropagation();
    };
    window.addEventListener("keydown", keyHandler, true);
  }
  function close() {
    if (keyHandler) window.removeEventListener("keydown", keyHandler, true);
    keyHandler = null;
    cleanups.splice(0).forEach(function (fn) { try { fn(); } catch (e) { /* ignore */ } });
    if (root) root.remove();
    root = null;
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) { try { lastFocus.focus(); } catch (e) { /* ignore */ } }
  }

  // ------------------------------------------------------------------ 1. the welcome carousel
  function intro() {
    var slides = C.slides;
    if (!slides.length) { write("intro", true); return; }
    openRoot("intro");
    root.appendChild(el("div", "ob-back"));
    var card = el("div", "ob-card");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-label", "Welcome to " + C.app);
    card.setAttribute("data-intro-card", "");
    card.tabIndex = -1;
    root.appendChild(card);
    emit("intro_start");

    var i = 0, dir = "next", n = slides.length;
    function explore() { write("intro", true); close(); emit("intro_skip"); pulseLauncher(); }
    function takeTour() { write("intro", true); close(); emit("intro_done"); startTour("all", 0, 0); }
    function go(to) { dir = to > i ? "next" : "back"; i = to; render(); }

    function words(idx, current) {
      var s = slides[idx];
      var box = el("div", current ? "ob-slide" : "ob-slide ob-ghost");
      if (!current) box.setAttribute("aria-hidden", "true");
      box.appendChild(el("div", "ob-step", "Step " + (idx + 1) + " of " + n));
      var h = el("h2", "ob-title", s.title);
      if (current) h.id = "ob-title";
      box.appendChild(h);
      var text = el("div", "ob-text");
      (s.body || []).forEach(function (para) { var p = el("p"); p.innerHTML = para; text.appendChild(p); });
      if (s.grid) {
        var ul = el("ul", "ob-grid");
        s.grid.forEach(function (f, k) {
          var li = el("li", current ? "ob-rise" : "");
          li.style.animationDelay = (0.05 * k).toFixed(2) + "s";
          var b = el("b", "", f.name);
          if (f.tag) b.appendChild(el("span", "ob-tag", f.tag));
          li.appendChild(b);
          li.appendChild(document.createTextNode(f.text || ""));
          ul.appendChild(li);
        });
        text.appendChild(ul);
      }
      if (s.event) text.appendChild(el("p", "ob-event", s.event));
      box.appendChild(text);
      return box;
    }
    function render() {
      var s = slides[i], last = i === n - 1;
      card.innerHTML = "";
      var panel = el("div", "ob-panel");
      panel.setAttribute("aria-hidden", "true");
      var brand = el("div", "ob-brand", C.app);
      if (C.brandSub) brand.appendChild(el("small", "", C.brandSub));
      panel.appendChild(brand);
      var wrap = el("div", "ob-picwrap"), pic = el("div", "ob-pic ob-float");
      if (s.picture) pic.innerHTML = '<svg viewBox="0 0 160 120" aria-hidden="true" focusable="false">' + s.picture + "</svg>";
      wrap.appendChild(pic);
      panel.appendChild(wrap);

      var body = el("div", "ob-body");
      var prog = el("div", "ob-prog"), bars = el("span", "ob-bars");
      bars.setAttribute("aria-hidden", "true");
      for (var k = 0; k < n; k++) bars.appendChild(el("i", k <= i ? "on" : ""));
      prog.appendChild(bars);
      prog.appendChild(button("ob-skip", "Skip", explore, "skip"));
      body.appendChild(prog);
      // All slides stacked in one grid cell (the others hidden): the tallest sets the height, nothing jumps.
      var w = el("div", "ob-words ob-in-" + dir);
      w.setAttribute("data-slide", String(i + 1));
      w.appendChild(words(i, true));
      for (var j = 0; j < n; j++) if (j !== i) w.appendChild(words(j, false));
      body.appendChild(w);
      var row = el("div", "ob-row");
      if (i > 0) row.appendChild(button("ob-btn", "Back", function () { go(i - 1); }, "back"));
      if (last) {
        row.appendChild(button("ob-btn", "Explore on my own", explore, "explore"));
        if (C.chapters.length) row.appendChild(button("ob-btn pri", "Take the tour", takeTour, "next"));
      } else {
        row.appendChild(button("ob-btn pri", "Next", function () { go(i + 1); }, "next"));
      }
      body.appendChild(row);
      card.appendChild(panel);
      card.appendChild(body);
      card.setAttribute("aria-describedby", "ob-title");
      card.focus();
    }
    listenKeys(function (e) {
      if (e.key === "Escape") { e.preventDefault(); explore(); }
      else if (e.key === "ArrowRight" && i < n - 1) { e.preventDefault(); go(i + 1); }
      else if (e.key === "ArrowLeft" && i > 0) { e.preventDefault(); go(i - 1); }
      else trap(card, e);
    });
    render();
  }

  // ------------------------------------------------------------------ 2. the chaptered tour
  // mode "all": every chapter in order, from the intro. mode "one": a single chapter, from the checklist or "Tour this page".
  var run = 0;
  var skipped = [];
  function startTour(mode, chapterIndex, stepIndex) {
    var chapters = C.chapters;
    if (!chapters.length) return;
    var token = ++run;
    var ci = chapterIndex || 0, si = stepIndex || 0;
    skipped = [];
    openRoot("tour");
    if (launcherEl) launcherEl.classList.add("ob-busy");
    emit("tour_start", { mode: mode, chapter: chapters[ci].id });

    // Four transparent blockers around the hole stop stray clicks on the page; a fifth covers the hole itself unless the
    // step asks the visitor to press the control. The spot draws the ring and dims everything else with its shadow.
    var spot = el("div", "ob-spot ob-none");
    var blockers = [0, 1, 2, 3, 4].map(function () { var b = el("div", "ob-block"); root.appendChild(b); return b; });
    root.appendChild(spot);
    var bubble = el("div", "ob-bubble");
    bubble.setAttribute("role", "dialog");
    bubble.setAttribute("aria-modal", "true");
    bubble.setAttribute("data-tour-bubble", "");
    bubble.tabIndex = -1;
    root.appendChild(bubble);
    var arrow = el("div", "ob-arrow");

    var stopWait = function () {};
    var target = null, lastBox = "", dir = 1;
    function leaveStep() {
      var ch = chapters[ci], step = ch && ch.steps[si];
      if (step && typeof step.after === "function") { try { step.after(); } catch (e) { /* ignore */ } }
    }
    function alive() { return token === run && root; }
    function end(completed) {
      stopWait();
      leaveStep();
      if (launcherEl) launcherEl.classList.remove("ob-busy");
      write("progress", null);
      emit(completed ? "tour_complete" : "tour_exit", { chapter: chapters[ci] && chapters[ci].id, step: si, skipped: skipped.slice() });
      close();
      if (!completed || mode === "one") openChecklist(); else pulseLauncher();
    }
    listenKeys(function (e) {
      if (e.key === "Escape") { e.preventDefault(); end(false); }
      else if (e.key === "ArrowRight") { e.preventDefault(); next(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); back(); }
      else trap(bubble, e);
    });

    function setBlockers(r, interactive) {
      var vw = window.innerWidth, vh = window.innerHeight, pad = 6;
      var boxes = r ? [
        [0, 0, vw, Math.max(0, r.top - pad)],                                         // above
        [0, r.bottom + pad, vw, Math.max(0, vh - r.bottom - pad)],                     // below
        [0, r.top - pad, Math.max(0, r.left - pad), r.height + pad * 2],               // left
        [r.right + pad, r.top - pad, Math.max(0, vw - r.right - pad), r.height + pad * 2], // right
        interactive ? [0, 0, 0, 0] : [r.left - pad, r.top - pad, r.width + pad * 2, r.height + pad * 2] // the hole
      ] : [[0, 0, vw, vh], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      boxes.forEach(function (b, k) {
        var s = blockers[k].style;
        s.left = b[0] + "px"; s.top = b[1] + "px"; s.width = b[2] + "px"; s.height = b[3] + "px";
      });
    }
    function centre() {
      if (arrow.parentNode) arrow.remove();
      spot.className = "ob-spot ob-none";
      spot.style.cssText = ""; // or the last step's rectangle stays lit
      setBlockers(null);
      bubble.style.left = Math.max(16, (window.innerWidth - bubble.offsetWidth) / 2) + "px";
      bubble.style.top = Math.max(16, (window.innerHeight - bubble.offsetHeight) / 2) + "px";
    }
    function place() {
      if (!alive()) return;
      var step = chapters[ci].steps[si];
      if (!target || !document.contains(target) || !visible(target)) {
        var again = step && find(step.target);
        if (!again) { centre(); lastBox = ""; return; }
        target = again;
      }
      var r = target.getBoundingClientRect(), pad = 6, vw = window.innerWidth, vh = window.innerHeight;
      var bw = bubble.offsetWidth, bh = bubble.offsetHeight;
      var box = [r.top, r.left, r.width, r.height, bw, bh, vw, vh].map(Math.round).join(",");
      if (box === lastBox) return;
      lastBox = box;
      spot.className = "ob-spot" + (step.action === "click" ? " ob-press" : "");
      spot.style.top = r.top - pad + "px";
      spot.style.left = r.left - pad + "px";
      spot.style.width = r.width + pad * 2 + "px";
      spot.style.height = r.height + pad * 2 + "px";
      setBlockers(r, step.action === "click");
      // Placement: the side the step asks for if it fits, else right of a narrow left-edge target, below, above, centre.
      var gap = 16, side = step.placement || "auto", top, left;
      function fits(s) {
        if (s === "right") return r.right + gap + bw < vw - 12;
        if (s === "left") return r.left - gap - bw > 12;
        if (s === "bottom") return r.bottom + gap + bh < vh - 12;
        if (s === "top") return r.top - gap - bh > 12;
        return false;
      }
      if (vw < 520) {
        // Phone: a bottom (or top) sheet the full width of the screen, on the half away from the target.
        // Below the target if it fits, else above, else at the foot so the target's heading stays readable.
        var lower = vh - r.bottom < bh + 16 && r.top >= bh + 16;
        bubble.style.left = "12px";
        bubble.style.top = (lower ? 12 : vh - bh - 12) + "px";
        bubble.setAttribute("data-side", lower ? "sheet-top" : "sheet-bottom");
        if (arrow.parentNode) arrow.remove();
        return;
      }
      if (side === "auto" || !fits(side)) {
        side = (r.left < 140 && r.width < vw / 3 && fits("right")) ? "right"
          : fits("bottom") ? "bottom" : fits("top") ? "top" : fits("right") ? "right" : fits("left") ? "left" : "over";
      }
      if (side === "right") { left = r.right + gap; top = r.top + r.height / 2 - bh / 2; }
      else if (side === "left") { left = r.left - gap - bw; top = r.top + r.height / 2 - bh / 2; }
      else if (side === "bottom") { top = r.bottom + gap; left = r.left + r.width / 2 - bw / 2; }
      else if (side === "top") { top = r.top - gap - bh; left = r.left + r.width / 2 - bw / 2; }
      else { top = vh - bh - 16; left = (vw - bw) / 2; } // a target taller than the screen: bubble at the foot
      left = Math.max(12, Math.min(left, vw - bw - 12));
      top = Math.max(12, Math.min(top, vh - bh - 12));
      bubble.style.left = left + "px";
      bubble.style.top = top + "px";
      bubble.setAttribute("data-side", side);
      if (side === "over") { if (arrow.parentNode) arrow.remove(); return; }
      if (!arrow.parentNode) bubble.appendChild(arrow);
      arrow.style.left = arrow.style.top = arrow.style.right = arrow.style.bottom = "";
      if (side === "right" || side === "left") {
        arrow.style[side === "right" ? "left" : "right"] = "-7px";
        arrow.style.top = Math.max(12, Math.min(r.top + r.height / 2 - top - 7, bh - 26)) + "px";
      } else {
        arrow.style.left = Math.max(12, Math.min(r.left + r.width / 2 - left - 7, bw - 26)) + "px";
        arrow.style[side === "bottom" ? "top" : "bottom"] = "-7px";
      }
    }

    function header(ch, stepNo, steps) {
      var h = el("div", "ob-chap");
      var label = mode === "all" ? "Chapter " + (ci + 1) + " of " + chapters.length + " \u00b7 " : "";
      h.appendChild(el("span", "", label + ch.title));
      h.appendChild(el("span", "ob-count", stepNo + " / " + steps));
      return h;
    }
    function waiting(ch) {
      bubble.innerHTML = "";
      bubble.setAttribute("data-state", "waiting");
      bubble.appendChild(header(ch, si + 1, ch.steps.length));
      bubble.appendChild(el("h3", "", "Opening " + ch.title + "\u2026"));
      var row = el("div", "ob-row");
      row.appendChild(button("ob-skip", "End tour", function () { end(false); }, "end"));
      row.appendChild(button("ob-btn", "Skip", next, "next"));
      bubble.appendChild(row);
      centre();
    }
    function render(ch, step) {
      var last = mode === "one" ? si === ch.steps.length - 1 : (ci === chapters.length - 1 && si === ch.steps.length - 1);
      bubble.innerHTML = "";
      bubble.setAttribute("data-state", "step");
      bubble.setAttribute("data-chapter", ch.id);
      bubble.setAttribute("data-step", String(si + 1));
      bubble.setAttribute("data-stop", Array.isArray(step.target) ? (target && target.getAttribute("data-tour")) || step.target[0] : step.target);
      bubble.setAttribute("aria-label", ch.title + ": " + step.title);
      bubble.appendChild(header(ch, si + 1, ch.steps.length));
      var h = el("h3", "", step.title);
      h.id = "ob-stop-title";
      bubble.appendChild(h);
      var p = el("p", "", step.text);
      p.id = "ob-stop-text";
      bubble.appendChild(p);
      bubble.setAttribute("aria-describedby", "ob-stop-text");
      if (!target && C.loadFailed && C.loadFailed()) {
        bubble.appendChild(el("p", "ob-try", "This part couldn't load just now. You can carry on and come back to it."));
      }
      if (step.action === "click" && target) bubble.appendChild(el("p", "ob-try", step.tryText || "Try it: press the highlighted control."));
      var row = el("div", "ob-row");
      row.appendChild(button("ob-skip", "End tour", function () { end(false); }, "end"));
      if (si > 0 || (mode === "all" && ci > 0)) row.appendChild(button("ob-btn", "Back", back, "back"));
      var nx = button("ob-btn pri", last ? "Done" : "Next", next, last ? "done" : "next");
      row.appendChild(nx);
      bubble.appendChild(row);
      lastBox = "";
      if (target && target.scrollIntoView) {
        var r = target.getBoundingClientRect();
        var avail = window.innerHeight - C.scrollOffset - (window.innerWidth < 1024 ? C.scrollBottom : 0);
        // Phones also scroll when the bubble (a full-width sheet) fits neither above nor below.
        var phone = window.innerWidth < 520, bh = bubble.offsetHeight;
        var boxedIn = phone && r.top < bh + 16 && window.innerHeight - r.bottom < bh + 16;
        if (r.top < C.scrollOffset || r.bottom > C.scrollOffset + avail || boxedIn) {
          // A target taller than the free area starts just under the header; anything else is centred in it.
          // One scroll call: a second one would interrupt it on pages with CSS smooth scrolling.
          var want = phone || r.height >= avail ? C.scrollOffset + 12 : C.scrollOffset + (avail - r.height) / 2;
          window.scrollBy({ top: r.top - want, behavior: "instant" });
        }
      }
      place();
      setTimeout(place, 260);
      nx.focus();
    }

    function show() {
      if (!alive()) return;
      var ch = chapters[ci];
      if (!ch) { end(true); return; }
      if (si >= ch.steps.length) { finishChapter(); return; }
      var step = ch.steps[si];
      write("progress", { mode: mode, chapter: ci, step: si });
      stopWait();
      target = null;
      // 1. the chapter's page: open it first if we are elsewhere
      if (ch.route && !C.onRoute(ch.route)) { waiting(ch); C.navigate(ch.route); }
      else if (!find(step.target)) waiting(ch);
      // 2. a step may prepare the page (open a drawer, switch a tab); it can return a promise
      var ready = Promise.resolve(typeof step.before === "function" ? step.before() : null);
      ready.then(function () {
        if (!alive()) return;
        stopWait = waitFor(step.target, step.timeout || C.targetTimeout, function (node) {
          if (!alive()) return;
          if (!node) {
            // Never appeared. Record it; an optional step is skipped in the direction of travel, any other step is
            // still shown, centred and without a spotlight, so the words are not lost and the visitor is never trapped.
            skipped.push(ch.id + ":" + (si + 1));
            root.setAttribute("data-skipped", skipped.join(","));
            emit("target_not_found", { chapter: ch.id, step: si + 1, target: step.target });
            if (step.optional) { si += dir; if (si < 0) si = 0; show(); return; }
            target = null;
            render(ch, step);
            return;
          }
          setTimeout(function () {
            if (!alive()) return;
            target = node;
            render(ch, step);
            announce(ch.title + ". " + step.title);
            emit("step", { chapter: ch.id, step: si + 1 });
            if (step.action === "click") armClick(node, step);
            if (step.advanceOn) armEvent(step);
          }, C.settleMs);
        });
      });
    }
    // An interactive step: the visitor's own press on the control (it reaches the app, the hole is open) moves on.
    // A step the app itself completes (canvas apps, forms): the app dispatches window event `step.advanceOn`,
    // e.g. window.dispatchEvent(new CustomEvent("ob:filter-applied")) from Dart or React.
    function armEvent(step) {
      var handler = function () { window.removeEventListener(step.advanceOn, handler); emit("step_action", { chapter: chapters[ci].id, step: si + 1 }); tick(); };
      window.addEventListener(step.advanceOn, handler);
      cleanups.push(function () { window.removeEventListener(step.advanceOn, handler); });
    }
    function tick() {
      var at = ci + ":" + si;
      bubble.appendChild(el("span", "ob-tick-flash", "\u2713"));
      setTimeout(function () { if (alive() && ci + ":" + si === at) next(); }, reduce ? 150 : 550);
    }
    function armClick(node, step) {
      var handler = function (e) {
        var r = node.getBoundingClientRect(), x = e.clientX, y = e.clientY;
        if (x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 6 && y <= r.bottom + 6) {
          window.removeEventListener("pointerdown", handler, true);
          emit("step_action", { chapter: chapters[ci].id, step: si + 1 });
          setTimeout(tick, step.afterClickMs || 50);
        }
      };
      window.addEventListener("pointerdown", handler, true);
      cleanups.push(function () { window.removeEventListener("pointerdown", handler, true); });
    }
    function finishChapter() {
      var ch = chapters[ci];
      markDone(ch.id);
      emit("chapter_done", { chapter: ch.id });
      if (mode === "one" || ci === chapters.length - 1) { end(true); return; }
      ci++;
      si = 0;
      show();
    }
    function next() {
      if (!alive()) return;
      leaveStep();
      cleanups.splice(0).forEach(function (fn) { fn(); });
      bindTracking();
      dir = 1;
      si++;
      show();
    }
    function back() {
      leaveStep();
      cleanups.splice(0).forEach(function (fn) { fn(); });
      bindTracking();
      dir = -1;
      if (si > 0) si--;
      else if (mode === "all" && ci > 0) { ci--; si = chapters[ci].steps.length - 1; }
      show();
    }
    // The target moves with layout, scrolling and (canvas apps) its own repaint: re-place on all of them.
    function bindTracking() {
      cleanups.push(function () { stopWait(); });
      window.addEventListener("resize", place, true);
      window.addEventListener("scroll", place, true);
      var ro = window.ResizeObserver ? new ResizeObserver(place) : null;
      if (ro) ro.observe(document.body);
      var poll = setInterval(place, 250);
      cleanups.push(function () {
        window.removeEventListener("resize", place, true);
        window.removeEventListener("scroll", place, true);
        if (ro) ro.disconnect();
        clearInterval(poll);
      });
    }
    bindTracking();
    show();
  }

  // ------------------------------------------------------------------ 3. launcher pill and the explore checklist
  var launcherEl = null, pill = null, panel = null;
  function chapterForThisPage() {
    for (var i = 0; i < C.chapters.length; i++) if (C.chapters[i].route && C.onRoute(C.chapters[i].route)) return i;
    return -1;
  }
  function launcher() {
    launcherEl = el("div", "ob-launcher");
    launcherEl.setAttribute("data-tour", "ob-launcher");
    if (C.launcher.position) Object.keys(C.launcher.position).forEach(function (k) { launcherEl.style[k] = C.launcher.position[k]; });
    pill = button("ob-pill", "", function () { panel.hidden ? openChecklist() : closeChecklist(); }, "launcher");
    pill.setAttribute("aria-expanded", "false");
    pill.setAttribute("aria-controls", "ob-panel");
    panel = el("div", "ob-panel-list");
    panel.id = "ob-panel";
    panel.setAttribute("role", "region");
    panel.setAttribute("aria-label", "Explore " + C.app);
    panel.hidden = true;
    launcherEl.appendChild(pill);
    launcherEl.appendChild(panel);
    live = el("div", "ob-live");
    live.setAttribute("aria-live", "polite");
    launcherEl.appendChild(live);
    document.body.appendChild(launcherEl);
    window.addEventListener("hashchange", refreshLauncher);
    window.addEventListener("popstate", refreshLauncher);
    refreshLauncher();
  }
  function refreshLauncher() {
    if (!pill) return;
    var total = C.chapters.length, done = doneList().filter(function (id) {
      return C.chapters.some(function (c) { return c.id === id; });
    }).length;
    pill.innerHTML = "";
    pill.appendChild(el("span", "ob-dot"));
    pill.appendChild(el("span", "", C.launcher.label || "Tour"));
    if (total) pill.appendChild(el("span", "ob-pcount", done + "/" + total));
    pill.setAttribute("aria-label", (C.launcher.label || "Tour") + (total ? ", " + done + " of " + total + " explored" : ""));
    if (panel && !panel.hidden) fillPanel();
  }
  function fillPanel() {
    panel.innerHTML = "";
    var info = C.launcher.info;
    var head = el("div", "ob-ph");
    head.appendChild(el("b", "", info && info.title ? info.title : "Explore " + C.app));
    var x = button("ob-x", "\u00d7", closeChecklist, "close");
    x.setAttribute("aria-label", "Close");
    head.appendChild(x);
    panel.appendChild(head);
    if (info && info.lines) info.lines.forEach(function (t) { panel.appendChild(el("p", "ob-pline", t)); });
    if (C.chapters.length) {
      var done = doneList(), here = chapterForThisPage();
      var meter = el("div", "ob-meter");
      var fill = el("i");
      fill.style.width = Math.round(100 * done.length / C.chapters.length) + "%";
      meter.appendChild(fill);
      panel.appendChild(meter);
      var ul = el("ul", "ob-list");
      C.chapters.forEach(function (ch, i) {
        var li = el("li", done.indexOf(ch.id) >= 0 ? "ob-done" : "");
        var b = button("ob-item", "", function () { closeChecklist(); startTour("one", i, 0); }, "chapter");
        b.setAttribute("data-chapter", ch.id);
        b.appendChild(el("span", "ob-tick", done.indexOf(ch.id) >= 0 ? "\u2713" : String(i + 1)));
        var t = el("span", "ob-it");
        t.appendChild(el("b", "", ch.title + (i === here ? "  \u00b7 this page" : "")));
        if (ch.summary) t.appendChild(el("small", "", ch.summary));
        b.appendChild(t);
        li.appendChild(b);
        ul.appendChild(li);
      });
      panel.appendChild(ul);
    }
    var links = el("div", "ob-links");
    if (C.chapters.length) {
      var here2 = chapterForThisPage();
      if (here2 >= 0) links.appendChild(button("ob-link", "Tour this page", function () { closeChecklist(); startTour("one", here2, 0); }, "this-page"));
      links.appendChild(button("ob-link", "Take the full tour", function () { closeChecklist(); startTour("all", 0, 0); }, "full"));
    }
    links.appendChild(button("ob-link", "Show the intro again", function () { closeChecklist(); OBTour.replayIntro(); }, "replay"));
    if (info && info.links) info.links.forEach(function (l) {
      var a = el("a", "", l.text);
      a.href = l.href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      links.appendChild(a);
    });
    panel.appendChild(links);
  }
  function openChecklist() {
    if (!panel) return;
    fillPanel();
    panel.hidden = false;
    pill.setAttribute("aria-expanded", "true");
    var first = panel.querySelector("button");
    if (first) first.focus();
  }
  function closeChecklist() {
    if (!panel) return;
    panel.hidden = true;
    pill.setAttribute("aria-expanded", "false");
  }
  function pulseLauncher() {
    if (!pill) return;
    pill.classList.remove("ob-pulse");
    void pill.offsetWidth;
    pill.classList.add("ob-pulse");
  }

  // ------------------------------------------------------------------ start
  var readyTimer = null;
  function whenReady(cb) {
    clearTimeout(readyTimer);
    (function poll() {
      var ok = false;
      try { ok = !!C.canStart(); } catch (e) { ok = false; }
      if (ok) readyTimer = setTimeout(cb, C.startDelay); else readyTimer = setTimeout(poll, 400);
    })();
  }
  function begin() {
    if (root) return;
    var p = progress();
    if (!introSeen()) intro();
    else if (p && C.chapters[p.chapter]) startTour(p.mode, p.chapter, p.step); // resume a tour a reload interrupted
  }

  var OBTour = {
    init: function (cfg) {
      if (C) return OBTour;
      C = defaults(cfg);
      var cfgNow = C;
      var go = function () {
        if (C !== cfgNow) return;
        launcher();
        if (C.autoStart) whenReady(begin);
      };
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
      return OBTour;
    },
    start: function () { whenReady(begin); },
    // Remove everything (dialog, launcher, listeners, timers, memory) so init() can run again for another user.
    // Stored progress stays in localStorage.
    destroy: function () {
      run++;
      clearTimeout(readyTimer);
      lastFocus = null;
      close();
      if (launcherEl) {
        window.removeEventListener("hashchange", refreshLauncher);
        window.removeEventListener("popstate", refreshLauncher);
        launcherEl.remove();
      }
      launcherEl = pill = panel = live = null;
      memory = {};
      skipped = [];
      C = null;
    },
    replayIntro: function () { run++; close(); write("intro", null); write("progress", null); intro(); },
    runChapter: function (id) {
      var i = C.chapters.findIndex(function (c) { return c.id === id; });
      if (i >= 0) startTour("one", i, 0);
    },
    tour: function () { startTour("all", 0, 0); },
    openChecklist: openChecklist,
    reset: function () { run++; close(); ["intro", "done", "progress"].forEach(function (n) { write(n, null); }); },
    state: function () { return { introSeen: introSeen(), done: doneList(), progress: progress(), skipped: skipped.slice() }; }
  };
  window.OBTour = OBTour;
  if (window.OB_CONFIG) OBTour.init(window.OB_CONFIG);
})();
