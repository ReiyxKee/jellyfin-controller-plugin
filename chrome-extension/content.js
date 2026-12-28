// Passes the request of the Phone Remote script in the Jellyfin page (Web/menu.js) on to background.js.
'use strict';
if (!document.documentElement.hasAttribute('data-phone-remote-extension')) {
  document.documentElement.setAttribute('data-phone-remote-extension', '');
  document.addEventListener('phoneremote-fullscreen', () => chrome.runtime.sendMessage('toggleFullscreen'));
}
