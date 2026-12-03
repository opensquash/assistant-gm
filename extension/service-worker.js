// Assistant GM — MV3 Service Worker
// Pure async/await, chrome.storage.session/local, openPanelOnActionClick, chrome.alarms.

const MENU_SCOUT = "fe-scout-selection";

async function registerMenus() {
  try {
    await chrome.contextMenus.removeAll();
    chrome.contextMenus.create({
      id: MENU_SCOUT,
      title: 'Scout "%s" in Assistant GM',
      contexts: ["selection"],
    });
  } catch (err) {
    console.error("Failed to register context menus:", err);
  }
}

async function initPanelBehavior() {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (err) {
    console.error("Failed to set side panel behavior:", err);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await initPanelBehavior();
  await registerMenus();
});

chrome.runtime.onStartup.addListener(async () => {
  await initPanelBehavior();
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "open-fantasy-panel") return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab?.windowId !== undefined) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
    }
  } catch (err) {
    console.error("Command open side panel failed:", err);
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_SCOUT) return;
  const query = String(info.selectionText ?? "").trim();
  if (!query) return;
  try {
    await chrome.storage.session.set({ pendingScout: { query, at: Date.now() } });
    if (tab?.windowId !== undefined) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
    }
    await chrome.action.setBadgeText({ text: "GO" });
    await chrome.action.setBadgeBackgroundColor({ color: "#D4FA00" });
    await chrome.alarms.create("clear-badge", { delayInMinutes: 0.5 });
    try {
      await chrome.runtime.sendMessage({ type: "FE_SCOUT_PLAYER", query });
    } catch {
      // Panel reads pendingScout from chrome.storage.session on boot.
    }
  } catch (err) {
    console.error("Context menu scout failed:", err);
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "clear-badge") return;
  try {
    await chrome.action.setBadgeText({ text: "" });
  } catch (err) {
    console.error("Failed to clear badge:", err);
  }
});
