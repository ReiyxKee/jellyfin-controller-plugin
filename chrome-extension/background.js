// A web page may only go full screen right after a click. An extension may do it to the browser window at any time,
// and Jellyfin's video already fills the window. It has no access to any site until its icon is clicked there.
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
  // Playing without a click is a site setting that only the user can change, so open it.
  await chrome.tabs.create({ url: 'sound.html?site=' + encodeURIComponent(url.origin), index: tab.index + 1 });
});

async function hint(tabId, badge, title) {
  await chrome.action.setBadgeText({ tabId, text: badge });
  await chrome.action.setTitle({ tabId, title });
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message === 'toggleFullscreen' && sender.tab) toggleFullscreen(sender.tab);
});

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
