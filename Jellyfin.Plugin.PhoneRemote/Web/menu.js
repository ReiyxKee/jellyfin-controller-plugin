/*
 * MenuInjection.cs adds this script to jellyfin-web's index.html as it is served. It adds:
 * - "Remote Play" in the sidebar below Home, and at the top of the home page. Touch screens only, every user.
 *   It opens the remote over the current page.
 * - "Remote Play" in the ⋯ menu of episodes, movies and videos (touch screens): pick a browser and it plays there.
 * - "Phone Remote" in the sidebar's Administration section (admins only): the page with the QR code and settings.
 * It also asks to allow the remote when the browser refuses to play or go full screen for it (see "blocked" below).
 */
(function () {
  'use strict';
  if (window.PhoneRemoteOverlay) return;
  var frame = null;
  var openedOn = '';

  // A frame, not a new page: the Jellyfin app stays loaded underneath, and the remote can use its sign-in.
  /** itemId: play this once a browser is chosen. */
  function open(itemId) {
    if (frame) return;
    openedOn = location.href;
    frame = document.createElement('iframe');
    frame.title = 'Phone Remote';
    frame.allow = 'fullscreen';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:100000;background:#10151c';
    frame.src = new URL('../PhoneRemote', location.href.split('#')[0]).href + (itemId ? '#/play/' + itemId : '');
    document.body.appendChild(frame);
    takeBackButton();
  }
  function close() {
    if (frame) frame.remove();
    frame = null;
    if (giveBackButton) giveBackButton();
    giveBackButton = null;
  }

  // The Android app's back button calls NavigationHelper.goBack(), which only knows jellyfin-web's own pages and exits
  // the app on its home page. While the remote is open, back belongs to the remote; on its first page it closes it.
  var giveBackButton = null;
  function takeBackButton() {
    var helper = window.NavigationHelper;
    if (!helper || !helper.goBack) return;
    var original = helper.goBack;
    helper.goBack = function () {
      var back = frame && frame.contentWindow.phoneRemoteBack;
      if (!back || !back()) close();
    };
    giveBackButton = function () { helper.goBack = original; };
  }
  window.PhoneRemoteOverlay = { open: open, close: close };
  // Going back past the remote's first screen moves the page underneath, so uncover it. Closing one of jellyfin-web's
  // dialogs also goes back, but stays on the same address.
  function moved() { if (location.href !== openedOn) close(); }
  window.addEventListener('popstate', moved);
  window.addEventListener('hashchange', moved);

  function isTouch() { return window.matchMedia('(pointer: coarse)').matches; }

  /** Above the home sections, not among them: jellyfin-web empties and refills those. */
  function addHomeButton() {
    if (!isTouch()) return;
    document.querySelectorAll('#homeTab > .sections').forEach(function (sections) {
      if (sections.parentNode.querySelector('.phoneRemoteHome')) return;
      var box = document.createElement('div');
      box.className = 'phoneRemoteHome padded-left padded-right';
      box.style.margin = '1em 0';
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'emby-button raised block';
      button.style.margin = '0';
      var icon = document.createElement('span');
      icon.className = 'material-icons settings_remote';
      icon.setAttribute('aria-hidden', 'true');
      var text = document.createElement('span');
      text.textContent = 'Remote Play';
      text.style.marginLeft = '.5em';
      button.append(icon, text);
      button.addEventListener('click', function () { open(); });
      box.appendChild(button);
      sections.parentNode.insertBefore(box, sections);
    });
  }

  /** Sidebar entry made from an existing one, so it looks and behaves like the rest. */
  function sidebarEntry(from, cls, label, href) {
    var a = from.cloneNode(true);
    a.classList.remove('editorViewMenu', 'navMenuOption-selected');
    a.classList.add(cls);
    a.setAttribute('data-itemid', cls);
    a.setAttribute('href', href);
    var icon = a.querySelector('.navMenuOptionIcon');
    if (icon) icon.className = 'material-icons navMenuOptionIcon settings_remote';
    var text = a.querySelector('.navMenuOptionText');
    if (text) text.textContent = label;
    return a;
  }

  function addRemotePlay() {
    var next = document.querySelector('.customMenuOptions'); // comes right after Home
    var home = next && next.parentNode.querySelector('.navMenuOption[href="#/home"]');
    if (!home || !isTouch() || next.parentNode.querySelector('.remotePlayLink')) return;
    var a = sidebarEntry(home, 'remotePlayLink', 'Remote Play', '#');
    a.addEventListener('click', function (e) {
      e.preventDefault(); // no page change; the sidebar still sees the click and closes
      open();
    }, true);
    next.parentNode.insertBefore(a, next);
  }

  function addLink() {
    var menu = document.querySelector('.adminMenuOptions .editorViewMenu');
    if (!menu || menu.parentNode.querySelector('.phoneRemoteLink')) return;
    var after = menu.parentNode.querySelector('.mcCuratorLink') || menu; // below Movie Curator when that is installed
    var a = sidebarEntry(menu, 'phoneRemoteLink', 'Phone Remote', '#/configurationpage?name=PhoneRemote');
    after.parentNode.insertBefore(a, after.nextSibling);
  }

  // ---- the item menu ----
  // jellyfin-web has no API for it: remember the item that was touched, then add to the menu that opens next.
  var PLAYABLE = ['Episode', 'Movie', 'Video', 'MusicVideo'];
  var touched = null; // { id, type, at }
  function remember(e) {
    var t = e.target;
    if (!t || !t.closest || t.closest('.actionSheet')) return;
    var row = t.closest('.card[data-id], .listItem[data-id]');
    var page = /^#\/details.*[?&]id=([0-9a-f]{32})/i.exec(location.hash);
    if (row) touched = { id: row.getAttribute('data-id'), type: row.getAttribute('data-type'), at: Date.now() };
    else if (page) touched = { id: page[1], type: null, at: Date.now() };
  }
  ['pointerdown', 'click', 'contextmenu'].forEach(function (name) { document.addEventListener(name, remember, true); });

  function addToItemMenu() {
    var sheet = document.querySelector('.actionSheet:not([data-remote-play])');
    if (!sheet || !isTouch()) return;
    var entry = function (id) { return sheet.querySelector('.actionSheetMenuItem[data-id="' + id + '"]'); };
    // Only item menus have these; sort and filter menus use the same kind of sheet.
    var model = ['playallfromhere', 'resume', 'queue', 'addtoplaylist', 'addtocollection', 'download', 'copy-stream', 'moremediainfo']
      .map(entry).filter(Boolean)[0];
    if (!model) return;
    sheet.setAttribute('data-remote-play', '');
    if (!touched || Date.now() - touched.at > 4000) return;
    var id = touched.id;
    var type = touched.type ? Promise.resolve(touched.type)
      : window.ApiClient.getItem(window.ApiClient.getCurrentUserId(), id).then(function (item) { return item.Type; });
    type.then(function (name) {
      if (PLAYABLE.indexOf(name) < 0 || !sheet.isConnected) return;
      var button = model.cloneNode(true);
      button.setAttribute('data-id', 'remoteplay'); // unknown to jellyfin-web, which then just closes the menu
      button.removeAttribute('autofocus');
      var icon = button.querySelector('.actionsheetMenuItemIcon');
      if (icon) {
        icon.className = icon.className.replace(/\s[a-z0-9_]+\s*$/, '') + ' settings_remote';
        icon.style.visibility = '';
      }
      var text = button.querySelector('.actionSheetItemText');
      if (text) text.textContent = 'Remote Play';
      button.querySelectorAll('.secondary, .actionSheetItemAsideText').forEach(function (x) { x.remove(); });
      button.addEventListener('click', function () { whenGone(sheet, function () { open(id); }); });
      var above = entry('playallfromhere') || entry('resume');
      if (above) above.parentNode.insertBefore(button, above.nextSibling);
      else model.parentNode.insertBefore(button, model.parentNode.firstChild);
    }).catch(function () { /* item not readable: no entry */ });
  }
  /** The menu goes back in history when it closes; opening before that is done would confuse the two. */
  function whenGone(sheet, then) {
    var tries = 0;
    var timer = setInterval(function () {
      if (sheet.isConnected && ++tries < 20) return;
      clearInterval(timer);
      setTimeout(then, 50);
    }, 50);
  }

  // ---- blocked by the browser ----
  // Browsers only start video once the page has been clicked, and only go full screen right after a click. Commands
  // from the remote are not clicks, and jellyfin-web ignores the refusal. No browser permission can be requested for
  // this, so ask here. One click allows video until the page is reloaded, and full screen is then kept (see "held").
  var prompt = null;
  var blocked = { video: null, full: false };

  function ask() {
    if (!prompt) {
      prompt = document.createElement('div');
      prompt.setAttribute('role', 'alert');
      // Already allowed on this computer: the browser still wants its click, but there is nothing left to ask.
      var known = remembered();
      prompt.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;justify-content:center;padding:24px;color:#fff;'
        + 'text-align:center;cursor:pointer;' + (known ? 'align-items:flex-end' : 'align-items:center;background:rgba(0,0,0,.75)');
      var box = known ? note() : question();
      if (isDesktopChrome()) box.appendChild(tips());
      prompt.appendChild(box);
      window.addEventListener('click', answer, true);
      window.addEventListener('keydown', answer, true);
      document.body.appendChild(prompt);
    }
  }
  function remembered() {
    try { return localStorage.getItem('phoneRemote.allowed') === '1'; } catch (e) { return false; }
  }
  function note() {
    var box = document.createElement('div');
    box.textContent = 'Click anywhere to let your phone continue';
    box.style.cssText = 'max-width:440px;margin-bottom:90px;padding:16px 24px;border-radius:14px;background:#1b222c;font-size:16px;line-height:1.45;box-shadow:0 4px 20px rgba(0,0,0,.5)';
    return box;
  }
  function question() {
    var box = document.createElement('div');
    box.style.cssText = 'max-width:440px;padding:28px;border-radius:14px;background:#1b222c;font-size:16px;line-height:1.45';
    var title = document.createElement('div');
    title.textContent = 'Let your phone control this screen?';
    title.style.cssText = 'font-size:24px;font-weight:600;margin-bottom:8px';
    var text = document.createElement('div');
    text.textContent = hasExtension() ? 'It can then play videos here until this page is reloaded.'
      : 'It can then play videos here in full screen, until this page is reloaded. Esc leaves full screen.';
    box.append(title, text);
    [['Allow', '#00a4dc', '#04121a'], ['Not now', '#283241', '#fff']].forEach(function (b) {
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = b[0];
      button.style.cssText = 'margin:20px 6px 0;padding:12px 28px;border:0;border-radius:10px;font:inherit;font-weight:600;cursor:pointer;'
        + 'background:' + b[1] + ';color:' + b[2];
      if (b[0] === 'Not now') button.setAttribute('data-no', '');
      box.appendChild(button);
    });
    var label = document.createElement('label');
    label.setAttribute('data-remember', '');
    label.style.cssText = 'display:block;margin-top:18px;cursor:pointer';
    var check = document.createElement('input');
    check.type = 'checkbox';
    check.style.marginRight = '8px';
    label.append(check, "Don't ask again on this computer");
    box.appendChild(label);
    return box;
  }
  /** chrome-extension/content.js sets this. */
  function hasExtension() { return document.documentElement.hasAttribute('data-phone-remote-extension'); }
  function isDesktopChrome() {
    return !isTouch() && /Chrome\//.test(navigator.userAgent) && !/Edg\/|OPR\//.test(navigator.userAgent);
  }
  var LATEST_EXTENSION = 'https://github.com/ReiyxKee/jellyfin-controller-plugin/releases/latest';

  /** How to be asked no more. A page cannot request either of these, so point at where they are. */
  function tips() {
    var box = document.createElement('div');
    box.className = 'phoneRemoteTips';
    box.style.cssText = 'margin-top:18px;padding-top:16px;border-top:1px solid #3a4656;font-size:14px;text-align:left';
    var section = function (title, text) {
      var strong = document.createElement('strong');
      strong.textContent = title;
      var body = document.createElement('div');
      body.style.cssText = 'margin-bottom:10px;color:#a3afbf';
      body.textContent = text;
      box.append(strong, body);
      return body;
    };
    if (!hasExtension()) {
      var body = section('Get the Chrome extension', 'It lets your phone play and use full screen without a click here. ');
      [['Download from GitHub', LATEST_EXTENSION], ['How to install', new URL('../PhoneRemote/Extension', location.href.split('#')[0]).href]].forEach(function (l) {
        var link = document.createElement('a');
        link.textContent = l[0];
        link.href = l[1];
        link.target = '_blank';
        link.rel = 'noopener';
        link.setAttribute('data-remember', '');
        link.style.cssText = 'color:#00a4dc;font-weight:600;margin-right:14px';
        body.append(link);
      });
    }
    section('Or set Sound to Allow', 'For playing only: click the icon left of the address, then Site settings > Sound > Allow, and reload this page. '
      + 'Your phone can then start videos without a click here.');
    return box;
  }
  function dismiss() {
    if (!prompt) return;
    window.removeEventListener('click', answer, true);
    window.removeEventListener('keydown', answer, true);
    prompt.remove();
    prompt = null;
    blocked = { video: null, full: false };
  }
  function answer(e) {
    if (/^(Shift|Control|Alt|Meta|Tab)$/.test(e.key || '')) return;
    if (e.key !== 'Escape' && e.target.closest && e.target.closest('[data-remember]')) return; // the box and the links are not answers
    e.preventDefault();
    e.stopImmediatePropagation(); // or jellyfin-web would pause the video again
    var todo = blocked;
    var check = prompt.querySelector('[data-remember] input');
    dismiss();
    if (e.key === 'Escape' || (e.target.hasAttribute && e.target.hasAttribute('data-no'))) return;
    if (check && check.checked) {
      try { localStorage.setItem('phoneRemote.allowed', '1'); } catch (err) { /* asks again next time */ }
    }
    if (!document.fullscreenElement && !hasExtension()) {
      document.documentElement.requestFullscreen().then(function () { held = true; }, function () {});
    }
    if (todo.video && todo.video.isConnected) todo.video.play().catch(function () {});
  }

  // jellyfin-web leaves full screen after each video, and getting back in would take another click. Once allowed, stay
  // in it between videos. By then the player is gone from the page; while it is there, someone chose to leave.
  var held = false;
  var exitFullscreen = document.exitFullscreen;
  if (exitFullscreen) {
    document.exitFullscreen = function () {
      if (held && !document.querySelector('video')) return Promise.resolve();
      return exitFullscreen.call(document);
    };
  }
  document.addEventListener('fullscreenchange', function () { if (!document.fullscreenElement) held = false; });

  var play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    var video = this;
    var result = play.apply(video, arguments);
    if (result && result.catch) {
      result.catch(function (err) {
        if (err.name !== 'NotAllowedError' || !video.isConnected) return;
        blocked.video = video;
        if (hasExtension() && !helpTimer) getHelp(); else ask();
      });
    }
    return result;
  };
  // The extension answers with "phoneremote-allowed", which counts as a click. Without an answer, ask after all.
  var helpTimer = 0;
  function getHelp() {
    helpTimer = setTimeout(function () {
      helpTimer = 0;
      if (blocked.video && blocked.video.isConnected && blocked.video.paused) ask();
    }, 3000);
    document.dispatchEvent(new Event('phoneremote-play'));
  }
  document.addEventListener('phoneremote-allowed', function () {
    if (blocked.video && blocked.video.isConnected) blocked.video.play().catch(function () {});
  });

  document.addEventListener('fullscreenerror', function () {
    if (!document.querySelector('video')) return;
    if (hasExtension()) {
      // It makes the window full screen, or restores it. The page itself never is, so each request ends up here.
      document.dispatchEvent(new Event('phoneremote-fullscreen'));
      return;
    }
    blocked.full = true;
    ask();
  });
  document.addEventListener('playing', function (e) {
    if (e.target !== blocked.video) return;
    blocked.video = null;
    clearTimeout(helpTimer);
    helpTimer = 0;
    if (blocked.full) ask(); else dismiss();
  }, true);

  new MutationObserver(function () {
    addLink();
    addRemotePlay();
    addHomeButton();
    addToItemMenu();
    if (prompt && !document.querySelector('video, audio')) dismiss(); // stopped meanwhile
  }).observe(document.body, { childList: true, subtree: true });
  addLink();
  addRemotePlay();
  addHomeButton();
})();
