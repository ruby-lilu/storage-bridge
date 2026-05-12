document.addEventListener("DOMContentLoaded", init);

// ─── State ────────────────────────────────────────────────────────────────────

let allTabs = [];
let loadedKeys = []; // [{ key, type }]  type = 'localStorage' | 'sessionStorage' | 'cookies'
let selectedTargets = []; // [{ tabId, origin, title, url }]

// ─── Init ──────────────────────────────────────────────────────────────────────

async function init() {
  allTabs = await chrome.tabs.query({});

  // ── Auto-fill source tab from the currently active tab ──
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (tab && tab.url && isHttpUrl(tab.url)) {
      const origin = new URL(tab.url).origin;
      document.getElementById("sourceTabId").value = tab.id;
      document.getElementById("sourceOrigin").value = origin;
      document.getElementById("sourceUrl").value = tab.url;
      showSourceTabInfo(tab);
    }
  } catch {
    // silently ignore
  }

  // ── Event bindings ──
  document.getElementById("btnTargetTabs").addEventListener("click", (e) => {
    e.stopPropagation();
    toggleTargetDropdown(e.currentTarget);
  });

  document.querySelectorAll('input[name="keyMode"]').forEach((radio) => {
    radio.addEventListener("change", onKeyModeChange);
  });

  document
    .getElementById("btnLoadKeys")
    .addEventListener("click", loadKeysFromSource);
  document
    .getElementById("btnSelectAll")
    .addEventListener("click", () => selectAllKeys(true));
  document
    .getElementById("btnSelectNone")
    .addEventListener("click", () => selectAllKeys(false));

  document.getElementById("btnTypeAll").addEventListener("click", () => {
    document.getElementById("chkLocalStorage").checked = true;
    document.getElementById("chkSessionStorage").checked = true;
    document.getElementById("chkCookies").checked = true;
    onStorageTypeChange();
  });

  document.getElementById("btnTypeNone").addEventListener("click", () => {
    document.getElementById("chkLocalStorage").checked = false;
    document.getElementById("chkSessionStorage").checked = false;
    document.getElementById("chkCookies").checked = false;
    onStorageTypeChange();
  });

  ["chkLocalStorage", "chkSessionStorage", "chkCookies"].forEach((id) => {
    document.getElementById(id).addEventListener("change", onStorageTypeChange);
  });

  document.getElementById("btnCopy").addEventListener("click", executeCopy);

  // Close dropdowns on outside click
  document.addEventListener("click", (e) => {
    if (
      !e.target.closest(".tab-dropdown") &&
      !e.target.closest(".btn-tab-select")
    ) {
      closeAllDropdowns();
    }
  });

  renderTargetList();
  validateForm();
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

function isHttpUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function closeAllDropdowns() {
  document
    .querySelectorAll(".tab-dropdown")
    .forEach((d) => d.classList.add("hidden"));
  document
    .querySelectorAll(".btn-tab-select")
    .forEach((b) => b.classList.remove("active"));
}

function positionDropdown(dropdown, btn) {
  const bodyRect = document.body.getBoundingClientRect();
  const btnRect = btn.getBoundingClientRect();
  dropdown.style.top = btnRect.bottom - bodyRect.top + 2 + "px";
  dropdown.style.left = btnRect.left - bodyRect.left + "px";
  dropdown.style.width = "320px";
}

// ─── Source Tab (auto-filled) ─────────────────────────────────────────────────

function showSourceTabInfo(tab) {
  const titleEl = document.getElementById("sourceTabTitle");
  const urlEl = document.getElementById("sourceTabUrl");
  titleEl.textContent = tab.title || "";
  urlEl.textContent = tab.url || "";
}

// ─── Target Tab Multi-Select ──────────────────────────────────────────────────

function toggleTargetDropdown(btn) {
  const dropdown = document.getElementById("targetTabDropdown");
  if (!dropdown.classList.contains("hidden")) {
    closeAllDropdowns();
    return;
  }
  closeAllDropdowns();

  const sourceTabId =
    parseInt(document.getElementById("sourceTabId").value) || -1;
  const filteredTabs = allTabs.filter(
    (t) => isHttpUrl(t.url) && t.id !== sourceTabId,
  );
  const selectedIds = new Set(selectedTargets.map((t) => t.tabId));

  if (filteredTabs.length === 0) {
    dropdown.innerHTML =
      '<div class="key-empty">没有其他可用的 HTTP 标签页</div>';
  } else {
    let html = "";
    for (const tab of filteredTabs) {
      const origin = new URL(tab.url).origin;
      const isSelected = selectedIds.has(tab.id);
      const displayTitle =
        tab.title && tab.title !== tab.url ? tab.title : origin;
      html += `<div class="tab-dropdown-item ${isSelected ? "selected" : ""}" data-tab-id="${tab.id}" data-origin="${escapeHtml(origin)}" data-title="${escapeHtml(displayTitle)}" data-url="${escapeHtml(tab.url)}">
        <div class="tab-check-icon ${isSelected ? "" : "empty"}">${isSelected ? "✓" : ""}</div>
        <div class="tab-item-row">
          <span class="tab-item-origin">${escapeHtml(origin)}</span>
          <span class="tab-item-title">${escapeHtml(displayTitle)}</span>
        </div>
      </div>`;
    }
    dropdown.innerHTML = html;

    dropdown.querySelectorAll(".tab-dropdown-item").forEach((item) => {
      item.addEventListener("click", (e) => {
        e.stopPropagation();
        const tabId = parseInt(item.dataset.tabId);
        const origin = item.dataset.origin;
        const title = item.dataset.title;
        const url = item.dataset.url;
        toggleTargetTab(tabId, origin, title, url);
        // Re-open dropdown so user can keep selecting
        toggleTargetDropdown(btn);
      });
    });
  }

  positionDropdown(dropdown, btn);
  dropdown.classList.remove("hidden");
  btn.classList.add("active");
}

function toggleTargetTab(tabId, origin, title, url) {
  const idx = selectedTargets.findIndex((t) => t.tabId === tabId);
  if (idx >= 0) {
    selectedTargets.splice(idx, 1);
  } else {
    selectedTargets.push({ tabId, origin, title, url });
  }
  renderTargetList();
  validateForm();
}

function removeTargetTab(tabId) {
  selectedTargets = selectedTargets.filter((t) => t.tabId !== tabId);
  renderTargetList();
  validateForm();
}

function renderTargetList() {
  const listEl = document.getElementById("targetTabList");
  if (selectedTargets.length === 0) {
    listEl.innerHTML =
      '<div class="target-tab-empty">点击右侧按钮选择目标标签页</div>';
    return;
  }
  let html = "";
  for (const t of selectedTargets) {
    const displayTitle = t.title && t.title !== t.url ? t.title : "";
    html += `<div class="target-chip">
      <span class="target-chip-origin">${escapeHtml(t.origin)}</span>
      ${displayTitle ? `<span class="target-chip-title">${escapeHtml(displayTitle)}</span>` : ""}
      <button class="target-chip-remove" data-tab-id="${t.tabId}" title="移除">×</button>
    </div>`;
  }
  listEl.innerHTML = html;
  listEl.querySelectorAll(".target-chip-remove").forEach((btn) => {
    btn.addEventListener("click", () => {
      removeTargetTab(parseInt(btn.dataset.tabId));
    });
  });
}

// ─── Storage Types ─────────────────────────────────────────────────────────────

function onStorageTypeChange() {
  validateForm();
  // Re-filter and re-render keys if already loaded
  if (loadedKeys.length > 0) {
    renderKeyList(loadedKeys);
  }
}

function getSelectedStorageTypes() {
  const types = [];
  if (document.getElementById("chkLocalStorage").checked)
    types.push("localStorage");
  if (document.getElementById("chkSessionStorage").checked)
    types.push("sessionStorage");
  return types;
}

// ─── Key Loading ───────────────────────────────────────────────────────────────

async function loadKeysFromSource() {
  const sourceTabIdStr = document.getElementById("sourceTabId").value;
  const sourceOrigin = document.getElementById("sourceOrigin").value;
  const includeCookies = document.getElementById("chkCookies").checked;
  const storageTypes = getSelectedStorageTypes();

  if (storageTypes.length === 0 && !includeCookies) {
    setStatus("请先选择至少一种存储类型", "error");
    return;
  }

  document.getElementById("keyLoading").classList.remove("hidden");
  document.getElementById("btnLoadKeys").disabled = true;
  setStatus("正在加载 keys...", "loading");

  try {
    const allKeys = [];

    if (storageTypes.length > 0 && sourceTabIdStr) {
      const tabKeys = await loadStorageKeysFromTab(
        parseInt(sourceTabIdStr),
        storageTypes,
      );
      allKeys.push(...tabKeys);
    }

    if (includeCookies && sourceOrigin) {
      const cookieKeys = await loadCookieKeys(sourceOrigin);
      allKeys.push(...cookieKeys);
    }

    loadedKeys = allKeys;
    renderKeyList(allKeys);
    setStatus(
      allKeys.length > 0 ? `已加载 ${allKeys.length} 个 key` : "源页面没有数据",
      "",
    );
  } catch (e) {
    setStatus("加载失败: " + e.message, "error");
    loadedKeys = [];
    renderKeyList([]);
  } finally {
    document.getElementById("keyLoading").classList.add("hidden");
    document.getElementById("btnLoadKeys").disabled = false;
  }
}

async function loadStorageKeysFromTab(tabId, storageTypes) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: contentScriptBootstrap,
    });
  } catch (_e) {
    throw new Error("无法注入脚本到该页面");
  }

  let res;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      res = await chrome.tabs.sendMessage(tabId, {
        action: "getStorageKeys",
        storageTypes,
      });
      break;
    } catch {
      if (attempt < 4) await new Promise((r) => setTimeout(r, 150));
    }
  }

  if (!res || !res.success) throw new Error(res?.error || "读取 keys 失败");

  const keys = [];
  for (const [type, keyList] of Object.entries(res.keys)) {
    for (const key of keyList) keys.push({ key, type });
  }
  return keys;
}

async function loadCookieKeys(origin) {
  const cookies = await chrome.cookies.getAll({ url: origin });
  return (cookies || []).map((c) => ({ key: c.name, type: "cookies" }));
}

/**
 * Content script bootstrap — injected into source (or target) tab pages.
 * Handles: 'readStorage', 'writeStorage', 'getStorageKeys'.
 * Uses window.__storageBridgeReady to prevent double injection.
 */
function contentScriptBootstrap() {
  if (window.__storageBridgeReady) return;
  window.__storageBridgeReady = true;

  function getStorage(type) {
    return type === "localStorage"
      ? window.localStorage
      : window.sessionStorage;
  }

  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    var action = msg.action;

    if (action === "readStorage") {
      try {
        var data = {};
        var storageTypes = msg.storageTypes;
        var selectedKeys = msg.selectedKeys;
        for (var i = 0; i < storageTypes.length; i++) {
          var type = storageTypes[i];
          var storage = getStorage(type);
          if (!storage) continue;
          data[type] = {};
          if (selectedKeys === "all") {
            for (var j = 0; j < storage.length; j++) {
              var k = storage.key(j);
              data[type][k] = storage.getItem(k);
            }
          } else {
            for (var j = 0; j < selectedKeys.length; j++) {
              var val = storage.getItem(selectedKeys[j]);
              if (val !== null) data[type][selectedKeys[j]] = val;
            }
          }
        }
        sendResponse({ success: true, data: data });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
      return true;
    }

    if (action === "writeStorage") {
      try {
        var written = 0;
        var data = msg.data;
        var types = Object.keys(data);
        for (var i = 0; i < types.length; i++) {
          var type = types[i];
          var entries = data[type];
          if (!entries) continue;
          var storage = getStorage(type);
          var keys = Object.keys(entries);
          for (var j = 0; j < keys.length; j++) {
            storage.setItem(keys[j], entries[keys[j]]);
            written++;
          }
        }
        sendResponse({ success: true, written: written });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
      return true;
    }

    if (action === "getStorageKeys") {
      try {
        var result = {};
        var storageTypes = msg.storageTypes;
        for (var i = 0; i < storageTypes.length; i++) {
          var type = storageTypes[i];
          var storage = getStorage(type);
          result[type] = [];
          if (storage) {
            for (var j = 0; j < storage.length; j++) {
              result[type].push(storage.key(j));
            }
          }
        }
        sendResponse({ success: true, keys: result });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
      return true;
    }
  });
}

// ─── Key List Rendering ───────────────────────────────────────────────────────

function renderKeyList(allKeys) {
  const container = document.getElementById("keyListContainer");
  const actions = document.getElementById("keyListActions");

  // Filter keys by currently checked storage types
  const activeTypes = new Set();
  if (document.getElementById("chkLocalStorage").checked)
    activeTypes.add("localStorage");
  if (document.getElementById("chkSessionStorage").checked)
    activeTypes.add("sessionStorage");
  if (document.getElementById("chkCookies").checked) activeTypes.add("cookies");

  const keys = allKeys.filter((k) => activeTypes.has(k.type));

  if (keys.length === 0) {
    container.innerHTML =
      '<div class="key-empty">暂无 keys（源页面为空或未选择存储类型）</div>';
    actions.classList.add("hidden");
    validateForm();
    return;
  }

  let html = "";
  for (const { key, type } of keys) {
    // Badge class: ls=green, ss=orange, ck=blue
    const badgeClass =
      type === "localStorage" ? "ls" : type === "sessionStorage" ? "ss" : "ck";
    html += `<div class="key-item">
      <input type="checkbox" class="key-checkbox" value="${escapeHtml(key)}" data-type="${type}" checked>
      <span class="key-name">${escapeHtml(key)}</span>
      <span class="key-type-badge ${badgeClass}">${badgeClass}</span>
    </div>`;
  }
  container.innerHTML = html;
  actions.classList.remove("hidden");
  validateForm();
}

function selectAllKeys(select) {
  document.querySelectorAll(".key-checkbox").forEach((cb) => {
    cb.checked = select;
  });
  validateForm();
}

function getSelectedKeyNames() {
  return Array.from(document.querySelectorAll(".key-checkbox:checked")).map(
    (cb) => cb.value,
  );
}

/**
 * Returns selected keys split into storage keys and cookie keys.
 * @returns {{ storage: string[], cookies: string[] }}
 */
function getSelectedKeyNamesByType() {
  const result = { storage: [], cookies: [] };
  document.querySelectorAll(".key-checkbox:checked").forEach((cb) => {
    const type = cb.dataset.type;
    if (type === "cookies") result.cookies.push(cb.value);
    else result.storage.push(cb.value);
  });
  return result;
}

// ─── Key Mode Toggle ──────────────────────────────────────────────────────────

function onKeyModeChange() {
  const mode = document.querySelector('input[name="keyMode"]:checked').value;
  const panel = document.getElementById("keyListPanel");
  if (mode === "specific") {
    panel.classList.remove("hidden");
    const sourceTabId = document.getElementById("sourceTabId").value;
    if (sourceTabId && loadedKeys.length === 0) loadKeysFromSource();
  } else {
    panel.classList.add("hidden");
  }
  validateForm();
}

// ─── Validation ────────────────────────────────────────────────────────────────

function validateForm() {
  const sourceTabId = document.getElementById("sourceTabId").value;
  const hasStorageType =
    document.getElementById("chkLocalStorage").checked ||
    document.getElementById("chkSessionStorage").checked ||
    document.getElementById("chkCookies").checked;

  const keyMode = document.querySelector('input[name="keyMode"]:checked').value;
  let keyValid = true;
  if (keyMode === "specific") {
    keyValid = getSelectedKeyNames().length > 0;
  }

  document.getElementById("btnCopy").disabled = !(
    sourceTabId &&
    selectedTargets.length > 0 &&
    hasStorageType &&
    keyValid
  );
}

// ─── Execute Copy ──────────────────────────────────────────────────────────────

async function executeCopy() {
  const btn = document.getElementById("btnCopy");
  btn.disabled = true;

  const sourceTabId = parseInt(document.getElementById("sourceTabId").value);
  const sourceOrigin = document.getElementById("sourceOrigin").value;
  const storageTypes = getSelectedStorageTypes();
  const includeCookies = document.getElementById("chkCookies").checked;

  const keyMode = document.querySelector('input[name="keyMode"]:checked').value;
  let selectedKeys = "all";
  let selectedCookieKeys = "all";

  if (keyMode === "specific") {
    const byType = getSelectedKeyNamesByType();
    if (byType.storage.length === 0 && byType.cookies.length === 0) {
      setStatus("请至少选择一个 key", "error");
      btn.disabled = false;
      return;
    }
    selectedKeys = byType.storage.length > 0 ? byType.storage : "all";
    selectedCookieKeys = byType.cookies.length > 0 ? byType.cookies : "all";
  }

  setStatus(`正在复制到 ${selectedTargets.length} 个目标...`, "loading");

  // Run copies in parallel
  const results = await Promise.all(
    selectedTargets.map(async (target) => {
      try {
        const r = await chrome.runtime.sendMessage({
          action: "copyStorage",
          sourceTabId,
          targetTabId: target.tabId,
          sourceUrl: sourceOrigin,
          targetUrl: target.origin,
          storageTypes,
          selectedKeys,
          includeCookies,
          selectedCookieKeys,
        });
        return { target, ok: true, data: r };
      } catch (e) {
        return { target, ok: false, error: e.message };
      }
    }),
  );

  // Format per-target success lines: "复制成功 → https://a.com: 3 ls, 2 ss, 1 ck"
  const successLines = results
    .filter((r) => r.ok && r.data && r.data.success)
    .map(({ target, data }) => {
      const parts = [];
      if (data.localStorage > 0) parts.push(`${data.localStorage} ls`);
      if (data.sessionStorage > 0) parts.push(`${data.sessionStorage} ss`);
      if (data.cookiesCopied > 0) parts.push(`${data.cookiesCopied} ck`);
      const detail = parts.length > 0 ? parts.join(", ") : "无数据";
      return `✓ 复制成功 → ${target.origin}: ${detail}`;
    });

  const failLines = results
    .filter((r) => !r.ok || !r.data || !r.data.success)
    .map(
      ({ target, error }) =>
        `❌复制失败 → ${target.origin}: ${error || r.data?.error || "未知错误"}`,
    );

  if (successLines.length > 0) {
    setStatus(successLines.join("\n"), "success");
  }
  if (failLines.length > 0) {
    setStatus(failLines.join("\n"), "error");
  }
  if (successLines.length === 0 && failLines.length === 0) {
    setStatus("没有可用的目标标签页", "error");
  }

  btn.disabled = false;
  validateForm();
}

// ─── Status ────────────────────────────────────────────────────────────────────

/**
 * Updates the status bar (div#status).
 * @param {string} text
 * @param {string} type  '' | 'success' | 'error' | 'loading'
 */
function setStatus(text, type) {
  const el = document.getElementById("status");
  el.textContent = text || "就绪"; // "就绪"
  el.className = "status" + (type ? " " + type : "");
}
