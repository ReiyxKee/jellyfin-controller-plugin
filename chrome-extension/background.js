// Chrome lets a web page play video only once it was clicked, and go full screen only right after a click.
// - Full screen: an extension may do it to the browser window at any time, and Jellyfin's video fills the window.
// - Play: only the debugger can stand in for the click. It is attached for a moment, once per page load; Chrome shows
//   its "started debugging this browser" bar meanwhile.
// It only acts on sites where its icon was clicked and Chrome's popup approved.
'use strict';

const before = new Map(); // window id -> its state before full screen

chrome.action.onClicked.addListener(async (tab) => {
  const url = /^https?:/.test(tab.url || '') ? new URL(tab.url) : null;
  if (!url || !/\/web\//.test(url.pathname)) {
    await hint(tab.id, '?', 'Open Jellyfin in this tab first, then click here');
    return;
  }
  const site = `${url.protocol}//${url.hostname}/*`;
  // Chrome shows its own approval popup. This has to be the first call: it needs the click.
  if (!await chrome.permissions.request({ origins: [site] })) return;

  const script = { id: site, matches: [site], js: ['content.js'], runAt: 'document_start', persistAcrossSessions: true };
  const known = await chrome.scripting.getRegisteredContentScripts({ ids: [site] });
  if (!known.length) await chrome.scripting.registerContentScripts([script]);
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  await hint(tab.id, 'ON', 'Phone Remote is allowed on this site');
});

async function hint(tabId, badge, title) {
  await chrome.action.setBadgeText({ tabId, text: badge });
  await chrome.action.setTitle({ tabId, title });
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (!sender.tab || sender.frameId !== 0) return;
  if (message === 'toggleFullscreen') toggleFullscreen(sender.tab);
  if (message === 'allowPlay') allowPlay(sender.tab);
});

/** Runs the page's own "phoneremote-allowed" handler as if the user had clicked. If this fails, the page asks. */
async function allowPlay(tab) {
  const target = { tabId: tab.id };
  await chrome.debugger.attach(target, '1.3');
  try {
    await chrome.debugger.sendCommand(target, 'Runtime.evaluate', {
      expression: "document.dispatchEvent(new Event('phoneremote-allowed'))", userGesture: true
    });
  } finally {
    await chrome.debugger.detach(target);
  }
}

async function toggleFullscreen(tab) {
  const window = await chrome.windows.get(tab.windowId);
  if (window.state === 'fullscreen') {
    await chrome.windows.update(window.id, { state: before.get(window.id) || 'normal' });
    before.delete(window.id);
    return;
  }
  before.set(window.id, window.state === 'maximized' ? 'maximized' : 'normal');
  await chrome.tabs.update(tab.id, { active: true }); // or another tab would fill the screen
  await chrome.windows.update(window.id, { state: 'fullscreen', focused: true });
}
