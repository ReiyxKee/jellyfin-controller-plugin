/*
 * "Phone Remote" in the sidebar's Administration section, which jellyfin-web shows to admins only.
 * MenuInjection.cs adds this script to jellyfin-web's index.html as it is served.
 * On a touch screen the entry opens the remote over the current page; elsewhere it opens the page with the QR code.
 */
(function () {
  'use strict';
  if (window.PhoneRemoteOverlay) return;
  var frame = null;

  // A frame, not a new page: the Jellyfin app stays loaded underneath, and the remote can use its sign-in.
  function open() {
    if (frame) return;
    frame = document.createElement('iframe');
    frame.title = 'Phone Remote';
    frame.allow = 'fullscreen';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:100000;background:#10151c';
    frame.src = new URL('../PhoneRemote', location.href.split('#')[0]).href;
    document.body.appendChild(frame);
  }
  function close() {
    if (frame) frame.remove();
    frame = null;
  }
  window.PhoneRemoteOverlay = { open: open, close: close };
  // Going back past the remote's first screen moves the page underneath, so uncover it.
  window.addEventListener('popstate', close);
  window.addEventListener('hashchange', close);

  function addLink() {
    var menu = document.querySelector('.adminMenuOptions .editorViewMenu');
    if (!menu || menu.parentNode.querySelector('.phoneRemoteLink')) return;
    var after = menu.parentNode.querySelector('.mcCuratorLink') || menu; // below Movie Curator when that is installed
    var a = menu.cloneNode(true);
    a.classList.remove('editorViewMenu', 'navMenuOption-selected');
    a.classList.add('phoneRemoteLink');
    a.setAttribute('data-itemid', 'phoneremote');
    a.setAttribute('href', '#/configurationpage?name=PhoneRemote');
    var icon = a.querySelector('.navMenuOptionIcon');
    if (icon) icon.className = 'material-icons navMenuOptionIcon settings_remote';
    var text = a.querySelector('.navMenuOptionText');
    if (text) text.textContent = 'Phone Remote';
    a.addEventListener('click', function (e) {
      if (!window.matchMedia('(pointer: coarse)').matches) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      open();
    }, true);
    after.parentNode.insertBefore(a, after.nextSibling);
  }

  new MutationObserver(addLink).observe(document.body, { childList: true, subtree: true });
  addLink();
})();
