import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './style.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode><App /></React.StrictMode>
);


/* === SAFE LICENSE POPUP & FIXED SETTINGS GUARD === */
(function installCleanLicensePopupOnly() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.__ckCleanLicensePopupInstalled) return;
  window.__ckCleanLicensePopupInstalled = true;

  function getOrCreateModal() {
    var backdrop = document.getElementById("ck-license-modal-backdrop");
    if (backdrop) return backdrop;

    backdrop = document.createElement("div");
    backdrop.id = "ck-license-modal-backdrop";
    backdrop.style.cssText =
      "position:fixed;inset:0;z-index:99999;display:none;align-items:center;justify-content:center;padding:16px;background:rgba(8,15,28,0.65);backdrop-filter:blur(4px);";

    var win = document.createElement("div");
    win.id = "ck-license-modal-window";
    win.style.cssText =
      "width:100%;max-width:430px;max-height:58dvh;overflow-y:auto;-webkit-overflow-scrolling:touch;border-radius:16px;padding:16px;background:#f6f3ec;color:#162133;box-shadow:0 18px 42px rgba(0,0,0,0.35);font-size:12px;line-height:1.55;";

    win.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;">' +
        '<strong style="font-size:13px;">Open-Source Licenses &amp; Third-Party Notices</strong>' +
        '<button type="button" id="ck-license-modal-close" style="padding:4px 10px;border-radius:8px;border:1px solid rgba(0,0,0,0.2);background:#fff;color:#162133;font-size:11px;cursor:pointer;">Close</button>' +
      '</div>' +
      '<div>' +
        '<p style="margin:0 0 8px;"><strong>Chess Knockz - Duel Arena</strong> uses the following free and open-source software libraries:</p>' +
        '<p style="margin:0 0 8px;"><strong>Stockfish Chess Engine</strong> - GPL-3.0<br/>https://github.com/official-stockfish/Stockfish</p>' +
        '<p style="margin:0 0 8px;"><strong>chess.js</strong> - BSD-2-Clause<br/>https://github.com/jhlywa/chess.js</p>' +
        '<p style="margin:0 0 8px;"><strong>React</strong> - MIT License<br/>https://react.dev</p>' +
        '<p style="margin:0 0 8px;"><strong>Capacitor</strong> - MIT License<br/>https://capacitorjs.com</p>' +
        '<p style="margin:0 0 8px;"><strong>Socket.IO Client</strong> - MIT License<br/>https://socket.io</p>' +
        '<p style="margin:0;"><strong>Lucide Icons</strong> - ISC License<br/>https://lucide.dev</p>' +
      '</div>';

    backdrop.addEventListener("click", function (ev) {
      if (ev.target === backdrop) {
        backdrop.style.display = "none";
      }
    });

    document.addEventListener("click", function (ev) {
      if (!ev.target) return;
      if (ev.target.id === "ck-license-modal-close") {
        ev.preventDefault();
        backdrop.style.display = "none";
        return;
      }

      var el = ev.target.closest ? ev.target.closest("button, a, [role='button'], .settings-row") : ev.target;
      if (!el) return;
      var txt = (el.innerText || el.textContent || "").toLowerCase();
      if (txt.includes("view licenses") || txt.includes("open source licenses") || txt.includes("open-source licenses")) {
        ev.preventDefault();
        ev.stopPropagation();
        var isDark = !document.querySelector(".app-shell.light");
        win.style.background = isDark ? "#13213a" : "#f6f3ec";
        win.style.color = isDark ? "#eef3fb" : "#162133";
        backdrop.style.display = "flex";
      }
    }, true);

    (document.body || document.documentElement).appendChild(backdrop);
    backdrop.appendChild(win);
    return backdrop;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", getOrCreateModal, { once: true });
  } else {
    getOrCreateModal();
  }
})();
/* === END SAFE LICENSE POPUP & FIXED SETTINGS GUARD === */
/* === CLICK-ONLY LICENSE POPUP === */
(function setupClickOnlyLicensePopup() {
  if (typeof document === "undefined" || window.__ckClickLicenseReady) return;
  window.__ckClickLicenseReady = true;

  function openModal() {
    var backdrop = document.getElementById("ck-license-backdrop");
    if (!backdrop) {
      backdrop = document.createElement("div");
      backdrop.id = "ck-license-backdrop";

      var box = document.createElement("div");
      box.id = "ck-license-box";

      var head = document.createElement("div");
      head.style.cssText = "display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;";

      var title = document.createElement("strong");
      title.textContent = "Open-Source Licenses & Third-Party Notices";
      title.style.fontSize = "13px";

      var closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.textContent = "Close";
      closeBtn.style.cssText = "padding:4px 10px;border-radius:8px;border:1px solid #999;background:#fff;color:#111;font-size:11px;";
      closeBtn.onclick = function () { backdrop.style.display = "none"; };

      head.appendChild(title);
      head.appendChild(closeBtn);

      var body = document.createElement("div");
      body.innerHTML =
        "<p><strong>Chess Knockz - Duel Arena</strong> uses open-source libraries:</p>" +
        "<p><strong>Stockfish Chess Engine</strong> - GPL-3.0<br/>https://github.com/official-stockfish/Stockfish</p>" +
        "<p><strong>chess.js</strong> - BSD-2-Clause<br/>https://github.com/jhlywa/chess.js</p>" +
        "<p><strong>React</strong> - MIT License<br/>https://react.dev</p>" +
        "<p><strong>Capacitor</strong> - MIT License<br/>https://capacitorjs.com</p>" +
        "<p><strong>Socket.IO Client</strong> - MIT License<br/>https://socket.io</p>" +
        "<p><strong>Lucide Icons</strong> - ISC License<br/>https://lucide.dev</p>";

      box.appendChild(head);
      box.appendChild(body);
      backdrop.appendChild(box);
      backdrop.onclick = function (ev) {
        if (ev.target === backdrop) backdrop.style.display = "none";
      };
      document.body.appendChild(backdrop);
    }

    var isDark = !document.querySelector(".app-shell.light");
    var boxEl = document.getElementById("ck-license-box");
    if (boxEl) {
      boxEl.style.background = isDark ? "#13213a" : "#f6f3ec";
      boxEl.style.color = isDark ? "#eef3fb" : "#162133";
    }
    backdrop.style.display = "flex";
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest("button, a, [role='button'], .settings-row") : null;
    if (!el) return;
    var txt = (el.innerText || el.textContent || "").toLowerCase();
    if (txt.includes("view licenses") || (txt.includes("open source licenses") && txt.length < 160)) {
      ev.preventDefault();
      ev.stopPropagation();
      openModal();
    }
  }, true);
})();
/* === END CLICK-ONLY LICENSE POPUP === */