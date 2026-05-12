chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "copyStorage") {
    handleCopyStorage(message)
      .then(sendResponse)
      .catch((err) => {
        sendResponse({ success: false, error: err.message });
      });
    return true;
  }
});

async function handleCopyStorage({
  sourceTabId,
  targetTabId,
  sourceUrl,
  targetUrl,
  storageTypes,
  selectedKeys,
  includeCookies,
  selectedCookieKeys,
}) {
  const storageTypesList = [...storageTypes];
  const result = { localStorage: 0, sessionStorage: 0, cookiesCopied: 0 };

  // Read storage from source
  if (storageTypesList.length > 0) {
    const sourceData = await injectAndSend(sourceTabId, {
      action: "readStorage",
      storageTypes: storageTypesList,
      selectedKeys,
    });

    if (!sourceData.success) {
      throw new Error("读取源页面失败: " + sourceData.error);
    }

    // Write storage to target
    const writeResult = await injectAndSend(targetTabId, {
      action: "writeStorage",
      data: sourceData.data,
    });

    if (!writeResult.success) {
      throw new Error("写入目标页面失败: " + writeResult.error);
    }

    // 按类型统计
    if (sourceData.data) {
      if (sourceData.data.localStorage) {
        result.localStorage = Object.keys(sourceData.data.localStorage).length;
      }
      if (sourceData.data.sessionStorage) {
        result.sessionStorage = Object.keys(
          sourceData.data.sessionStorage,
        ).length;
      }
    }
  }

  // Handle cookies
  if (includeCookies) {
    result.cookiesCopied = await copyCookies(
      sourceUrl,
      targetUrl,
      selectedCookieKeys || selectedKeys,
    );
  }

  return { success: true, ...result };
}

async function injectAndSend(tabId, message) {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: getContentScript,
  });

  // 带重试的消息发送
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await chrome.tabs.sendMessage(tabId, message);
      return res;
    } catch {
      if (attempt < 4) await new Promise((r) => setTimeout(r, 150));
    }
  }
  throw new Error("无法与页面通信");
}

// 返回 content script 的代码，会在目标页面中执行
function getContentScript() {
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
              var key = storage.key(j);
              data[type][key] = storage.getItem(key);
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

async function copyCookies(sourceUrl, targetUrl, selectedKeys) {
  const cookies = await chrome.cookies.getAll({ url: sourceUrl });
  if (!cookies.length) return 0;

  const sourceOrigin = new URL(sourceUrl);
  const targetOrigin = new URL(targetUrl);

  let copied = 0;
  for (const cookie of cookies) {
    if (selectedKeys !== "all" && !selectedKeys.includes(cookie.name)) continue;

    const newCookie = {
      url: targetOrigin.origin + cookie.path,
      name: cookie.name,
      value: cookie.value,
      path: cookie.path,
      secure: targetOrigin.protocol === "https:" ? cookie.secure : false,
      httpOnly: cookie.httpOnly,
      sameSite: cookie.sameSite || "lax",
    };

    // 将 cookie.domain 字符串中的 source 域名替换为 target 域名
    if (cookie.domain) {
      newCookie.domain = targetOrigin.hostname;
    }

    if (cookie.expirationDate) {
      newCookie.expirationDate = cookie.expirationDate;
    }

    try {
      await chrome.cookies.set(newCookie);
      copied++;
    } catch (e) {
      console.warn(`Failed to set cookie ${cookie.name}:`, e.message);
    }
  }
  return copied;
}
