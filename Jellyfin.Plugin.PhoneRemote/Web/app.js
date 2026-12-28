'use strict';
(() => {
  const BASE = window.BASE;
  const TICKS = 1e7;
  const $ = (id) => document.getElementById(id);
  const store = {
    get: (k) => { try { return JSON.parse(localStorage.getItem('phoneRemote.' + k)); } catch { return null; } },
    set: (k, v) => localStorage.setItem('phoneRemote.' + k, JSON.stringify(v)),
    del: (k) => localStorage.removeItem('phoneRemote.' + k)
  };

  let deviceId = store.get('deviceId');
  if (!deviceId) {
    // crypto.randomUUID is missing on plain http, which is how most home servers run.
    deviceId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    store.set('deviceId', deviceId);
  }
  let auth = null;                         // { token, userId, shared, deviceId }; shared: Jellyfin's own sign-in
  let targetDevice = store.get('target');  // DeviceId of the chosen browser; survives page reloads there
  let session = null;                      // latest session info of that browser
  let clock = { ticks: -1, at: 0 };        // last reported position and when it arrived
  let seekHold = 0;                        // ignore reported positions until then, after a seek
  let stopped = null;                      // { id, at, checkIn } of the video stopped from here
  let renderId = 0;
  let starting = false;                    // asked to play, not reported by the browser yet
  let waitUntil = 0;                       // until then, nothing playing can mean it is still loading
  let lastPlaying = 0;                     // when something was last seen playing

  // ---- helpers ----
  const ICONS = {
    back: 'M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z',
    search: 'M15.5 14h-.8l-.3-.3A6.5 6.5 0 1 0 13.7 14.4l.3.3v.8l5 5 1.5-1.5zM9.5 14a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z',
    screen: 'M21 3H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5v2h8v-2h5a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 14H3V5h18z',
    play: 'M8 5v14l11-7z', pause: 'M6 19h4V5H6zm8-14v14h4V5z', stop: 'M6 6h12v12H6z',
    prev: 'M6 6h2v12H6zm3.5 6 8.5 6V6z', next: 'M6 18l8.5-6L6 6zM16 6v12h2V6z',
    rewind: 'M11 18V6l-8.5 6zm.5-6 8.5 6V6z', forward: 'M4 18l8.5-6L4 6zm9-12v12l8.5-6z',
    volume: 'M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z',
    muted: 'M3 9v6h4l5 5V4L7 9zm18.5.4L20.1 8 18 10.1 15.9 8l-1.4 1.4 2.1 2.1-2.1 2.1 1.4 1.4 2.1-2.1 2.1 2.1 1.4-1.4-2.1-2.1z',
    full: 'M7 14H5v5h5v-2H7zm-2-4h2V7h3V5H5zm12 7h-3v2h5v-5h-2zM14 5v2h3v3h2V5z',
    close: 'M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4l5.6 5.6L5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6z',
    folder: 'M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8z'
  };
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }
  // Children are added as text nodes, so names from the server can never become markup.
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null) continue;
      if (k in el && k !== 'style') el[k] = v; else el.setAttribute(k, v);
    }
    el.append(...children.flat().filter((c) => c != null && c !== false));
    return el;
  }
  const iconButton = (name, label, onclick, cls = '') => h('button', { className: 'icon ' + cls, title: label, 'aria-label': label, onclick }, icon(name));
  function setIcon(button, name, label) {
    if (button.dataset.icon === name) return;
    button.dataset.icon = name;
    button.replaceChildren(icon(name));
    button.title = label;
    button.setAttribute('aria-label', label);
  }
  let toastTimer;
  function toast(message, ms = 3000) {
    $('toast').textContent = message;
    $('toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('show'), ms);
  }
  function time(ticks) {
    const s = Math.max(0, Math.floor(ticks / TICKS));
    const pad = (n) => String(n).padStart(2, '0');
    const hours = Math.floor(s / 3600);
    return (hours ? hours + ':' + pad(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + pad(s % 60);
  }

  // ---- Jellyfin API ----
  async function api(method, path, { query, body } = {}) {
    const q = new URLSearchParams(Object.entries(query || {}).filter(([, v]) => v != null)).toString();
    const used = auth;
    // With a shared token only the token is sent: Jellyfin would rename the phone's own session to match the rest.
    const header = used?.shared
      ? `MediaBrowser Token="${used.token}"`
      : `MediaBrowser Client="Phone Remote", Device="Phone", DeviceId="${deviceId}", Version="1.0.0"` + (used ? `, Token="${used.token}"` : '');
    let res;
    try {
      res = await fetch(BASE + path + (q ? '?' + q : ''), {
        method,
        headers: { Authorization: header, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined
      });
    } catch {
      throw new Error('Cannot reach the Jellyfin server');
    }
    if (res.status === 401 && used) {
      if (used === auth) signOut(); // not when another request already did
      throw new Error('Please sign in again');
    }
    if (!res.ok) {
      throw Object.assign(new Error(res.status === 403 ? 'Your account is not allowed to do that' : `Jellyfin returned error ${res.status}`), { status: res.status });
    }
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }
  const get = (path, query) => api('GET', path, { query });
  const post = (path, query, body) => api('POST', path, { query, body });

  function signedIn(result) {
    auth = { token: result.AccessToken, userId: result.User.Id };
    store.set('auth', auth);
    location.hash = '#/devices';
    render();
  }
  function signOut() {
    if (auth?.shared) {
      auth = store.get('auth'); // Jellyfin's sign-in is not ours to remove; fall back to the remote's own
    } else {
      auth = null;
      store.del('auth');
    }
    session = null;
    render();
  }

  // ---- Jellyfin's own sign-in on this phone ----
  function jellyfinPage() {
    try { return window.parent !== window && window.parent.PhoneRemoteOverlay ? window.parent : null; } catch { return null; }
  }
  /** Finds the sign-in of the Jellyfin page or app this is opened in, or of Jellyfin in the same browser. */
  async function sharedAuth() {
    try {
      const { Id } = await get('/System/Info/Public');
      const client = jellyfinPage()?.ApiClient;
      if (client?.accessToken() && client.serverId() === Id) {
        return { token: client.accessToken(), userId: client.getCurrentUserId(), deviceId: client.deviceId(), shared: true };
      }
      const saved = JSON.parse(localStorage.getItem('jellyfin_credentials'))?.Servers || [];
      const server = saved.find((s) => s.Id === Id && s.AccessToken && s.UserId);
      return server ? { token: server.AccessToken, userId: server.UserId, deviceId: localStorage.getItem('_deviceId2'), shared: true } : null;
    } catch {
      return null;
    }
  }

  // ---- controlling the browser ----
  const nowPlaying = () => session?.NowPlayingItem;
  function position() {
    const item = nowPlaying();
    if (!item) return 0;
    const moving = session.PlayState.IsPaused ? 0 : (Date.now() - clock.at) * 1e4 * (session.PlayState.PlaybackRate || 1);
    return Math.min(clock.ticks + moving, item.RunTimeTicks || Infinity);
  }
  async function refreshSession() {
    if (!auth || !targetDevice) { session = null; return; }
    const sessions = await get('/Sessions', { controllableByUserId: auth.userId, deviceId: targetDevice });
    const next = sessions[0] || null;
    if (next) hideStopped(next);
    const ticks = next?.PlayState?.PositionTicks || 0;
    const changed = next?.NowPlayingItem?.Id !== nowPlaying()?.Id;
    const pauseChanged = next?.PlayState?.IsPaused !== session?.PlayState?.IsPaused;
    if (changed || (Date.now() > seekHold && (ticks !== clock.ticks || pauseChanged))) {
      clock = { ticks, at: Date.now() };
    }
    session = next;
    update();
  }
  /**
   * A progress report that reaches Jellyfin after the stop makes it list the video as playing for
   * minutes. Hide that leftover until the browser reports again, which only a playing video does.
   */
  function hideStopped(next) {
    if (!stopped) return;
    const settling = stopped.checkIn === undefined || Date.now() < stopped.at + 3000;
    if (settling) stopped.checkIn = next.LastPlaybackCheckIn;
    const alive = !settling && next.LastPlaybackCheckIn !== stopped.checkIn;
    if (alive || (next.NowPlayingItem && next.NowPlayingItem.Id !== stopped.id)) stopped = null;
    else delete next.NowPlayingItem;
  }
  async function stop() {
    stopped = { id: nowPlaying().Id, at: Date.now() };
    if (!await playstate('Stop')) {
      stopped = null;
      return;
    }
    if (session) delete session.NowPlayingItem; // do not wait for the next report
    waitUntil = lastPlaying = 0;
    update();
  }
  async function send(action) {
    if (!session) {
      location.hash = '#/devices';
      toast('Choose a browser first');
      return false;
    }
    try {
      await action('/Sessions/' + session.Id);
      setTimeout(() => refreshSession().catch(() => {}), 350);
      return true;
    } catch (e) {
      toast(e.message);
      return false;
    }
  }
  const playstate = (command, query) => send((s) => post(`${s}/Playing/${command}`, query));
  const command = (name, args) => send((s) => post(`${s}/Command`, null, { Name: name, Arguments: args || {} }));
  function seek(ticks) {
    const end = nowPlaying()?.RunTimeTicks;
    ticks = Math.round(Math.max(0, end ? Math.min(ticks, end - TICKS) : ticks));
    clock = { ticks, at: Date.now() };
    seekHold = Date.now() + 2000;
    update();
    return playstate('Seek', { seekPositionTicks: ticks });
  }
  /** The browser may refuse to start video until its page is clicked. Say so if it is still paused after a while. */
  let playCheck;
  function expectPlaying() {
    clearTimeout(playCheck);
    playCheck = setTimeout(() => {
      if (nowPlaying() && session.PlayState.IsPaused) toast(`Not playing? Click Allow on the Jellyfin page on ${session.DeviceName}. The browser needs that after every reload.`, 7000);
    }, 3500);
  }
  function changeTrack(name) {
    waitUntil = Date.now() + 10000;
    playstate(name);
    expectPlaying();
  }
  const skip = (seconds) => seek(position() + seconds * TICKS);
  function togglePlay() {
    if (!nowPlaying()) return;
    clock = { ticks: position(), at: Date.now() };
    session.PlayState.IsPaused = !session.PlayState.IsPaused;
    update();
    playstate(session.PlayState.IsPaused ? 'Pause' : 'Unpause');
    if (session.PlayState.IsPaused) clearTimeout(playCheck); else expectPlaying();
  }

  /** Episodes and home videos are sent with their neighbours, which is what makes next and previous work. */
  async function queueFor(item) {
    let list = [];
    if (item.Type === 'Episode' && item.SeriesId) {
      list = (await get(`/Shows/${item.SeriesId}/Episodes`, { userId: auth.userId, isMissing: false })).Items;
    } else if (item.Type === 'Video' && item.ParentId) {
      list = (await get('/Items', { userId: auth.userId, parentId: item.ParentId, includeItemTypes: 'Video', sortBy: 'SortName' })).Items;
    }
    const index = list.findIndex((i) => i.Id === item.Id);
    if (index < 0) return { ids: [item.Id], start: 0 };
    const from = Math.max(0, index - 20); // ids travel in the URL, so keep the list bounded
    return { ids: list.slice(from, from + 100).map((i) => i.Id), start: index - from };
  }
  async function play(item, startTicks) {
    const ok = await send(async (s) => {
      const queue = await queueFor(item);
      await post(`${s}/Playing`, { playCommand: 'PlayNow', itemIds: queue.ids.join(','), startIndex: queue.start, startPositionTicks: startTicks });
    });
    if (!ok) return;
    stopped = null;
    starting = true;
    waitUntil = Date.now() + 15000;
    expectPlaying();
    location.hash = '#/now';
  }

  // ---- views ----
  function image(item, wide, width) {
    const url = (id, type, tag) => `${BASE}/Items/${id}/Images/${type}?maxWidth=${width}&quality=85&tag=${tag}`;
    const primary = item.ImageTags?.Primary ? url(item.Id, 'Primary', item.ImageTags.Primary) : null;
    const series = item.SeriesPrimaryImageTag ? url(item.SeriesId, 'Primary', item.SeriesPrimaryImageTag) : null;
    if (!wide) return primary || series;
    if (item.Type === 'Episode' && primary) return primary;
    if (item.ImageTags?.Thumb) return url(item.Id, 'Thumb', item.ImageTags.Thumb);
    if (item.BackdropImageTags?.length) return url(item.Id, 'Backdrop', item.BackdropImageTags[0]);
    if (item.ParentBackdropImageTags?.length) return url(item.ParentBackdropItemId, 'Backdrop', item.ParentBackdropImageTags[0]);
    return primary || series;
  }
  function subtitle(item) {
    if (item.Type === 'Episode') {
      const number = item.IndexNumber != null ? `S${item.ParentIndexNumber ?? '?'}:E${item.IndexNumber}` : '';
      return [item.SeriesName, number].filter(Boolean).join(' · ');
    }
    return item.ProductionYear ? String(item.ProductionYear) : '';
  }
  /** Episodes play at once, from where they were left; folders and everything else open their page. */
  async function openCard(item, button) {
    if (item.Type !== 'Episode') {
      location.hash = `#/${item.IsFolder ? 'browse' : 'item'}/${item.Id}`;
    } else if (nowPlaying()?.Id === item.Id) {
      location.hash = '#/now'; // already on, do not start it over
    } else {
      button.disabled = true; // a second tap must not start it twice
      await play(item, item.UserData?.PlaybackPositionTicks || 0);
      button.disabled = false;
    }
  }
  function card(item, wide) {
    const src = image(item, wide, wide ? 480 : 300);
    const percent = item.UserData?.PlayedPercentage;
    return h('button', { className: 'card', onclick(e) { openCard(item, e.currentTarget); } },
      h('div', { className: 'art' }, icon(item.IsFolder ? 'folder' : 'play'),
        src && h('img', { src, alt: '', loading: 'lazy', onerror() { this.remove(); } }),
        percent > 0 && percent < 100 && h('div', { className: 'bar', style: `width:${percent}%` })),
      h('div', { className: 'clip' }, item.Name),
      h('div', { className: 'clip dim' }, subtitle(item)));
  }

  function loginView(view) {
    const error = h('p', { className: 'error', role: 'alert' });
    const user = h('input', { type: 'text', autocomplete: 'username', autocapitalize: 'none', required: true });
    const password = h('input', { type: 'password', autocomplete: 'current-password' });
    view.append(h('h1', null, 'Sign in to Jellyfin'),
      h('form', {
        onsubmit: async (e) => {
          e.preventDefault();
          error.textContent = '';
          try {
            signedIn(await post('/Users/AuthenticateByName', null, { Username: user.value, Pw: password.value }));
          } catch (err) {
            error.textContent = err.status === 401 ? 'Wrong user name or password' : err.message;
          }
        }
      }, h('label', null, 'User name', user), h('label', null, 'Password', password), error,
        h('button', { className: 'primary', type: 'submit' }, 'Sign in')),
      h('button', { className: 'secondary', onclick: () => quickConnect(view, error) }, 'Use Quick Connect'));
  }
  async function quickConnect(view, error) {
    const mine = renderId;
    try {
      const request = await post('/QuickConnect/Initiate');
      view.replaceChildren(h('h1', null, 'Quick Connect'),
        h('p', null, 'In Jellyfin on your computer, open your user menu, choose Quick Connect and enter:'),
        h('div', { className: 'code' }, request.Code),
        h('button', { className: 'secondary', onclick: render }, 'Cancel'));
      while (mine === renderId) {
        await new Promise((r) => setTimeout(r, 2000));
        if (mine !== renderId) return;
        if ((await get('/QuickConnect/Connect', { secret: request.Secret })).Authenticated) {
          signedIn(await post('/Users/AuthenticateWithQuickConnect', null, { Secret: request.Secret }));
          return;
        }
      }
    } catch (e) {
      if (mine !== renderId) return;
      if (!error.isConnected) render();
      error.textContent = e.status === 401 ? 'Quick Connect is turned off on this server' : e.message;
      toast(error.textContent);
    }
  }

  /** With an item id, choosing a browser plays that item there. */
  async function devicesView(view, alive, id) {
    const item = id ? await get('/Items/' + id, { userId: auth.userId }) : null;
    if (!alive()) return;
    const here = h('div', null, h('p', { className: 'dim' }, 'Scanning…'));
    const others = h('div', null, h('p', { className: 'dim' }, 'Scanning…'));
    view.append(h('h1', null, item ? `Play “${item.Name}” on` : 'Choose what to control'), item && subtitle(item) ? h('p', { className: 'dim' }, subtitle(item)) : '', h('h2', null, 'Open on this server'), here,
      h('h2', null, 'Other servers with Phone Remote'), others,
      h('button', { className: 'primary', onclick: render }, 'Scan again'),
      auth.shared ? '' : h('button', { className: 'secondary', onclick: async () => { await post('/Sessions/Logout').catch(() => {}); if (auth) signOut(); } }, 'Sign out'));

    const showSessions = async () => {
      const sessions = (await get('/Sessions', { controllableByUserId: auth.userId })).filter((s) => s.DeviceId !== deviceId && s.DeviceId !== auth.deviceId);
      if (!alive()) return;
      here.replaceChildren(...sessions.map((s) => h('button', { className: 'row' + (s.DeviceId === targetDevice ? ' on' : ''), onclick: () => choose(s, item) },
        icon('screen'),
        h('div', { className: 'grow' },
          h('div', { className: 'clip' }, `${s.DeviceName} · ${s.Client}`),
          h('div', { className: 'clip small dim' }, [s.UserName, s.RemoteEndPoint, s.NowPlayingItem ? 'Playing ' + s.NowPlayingItem.Name : 'Idle'].filter(Boolean).join(' · '))))));
      if (!sessions.length) here.append(h('p', { className: 'dim' }, 'Nothing found. Open Jellyfin in your computer\'s browser and sign in; it will appear here.'));
    };
    const showServers = async () => {
      const [servers, self] = await Promise.all([get('/PhoneRemote/Scan'), get('/System/Info/Public')]);
      if (!alive()) return;
      const list = servers.filter((s) => s.Id !== self.Id);
      others.replaceChildren(...list.map((s) => h('a', { className: 'row', href: s.Address.replace(/\/$/, '') + '/PhoneRemote' },
        icon('screen'), h('div', { className: 'grow' }, h('div', { className: 'clip' }, s.Name), h('div', { className: 'clip small dim' }, s.Address)))));
      if (!list.length) others.append(h('p', { className: 'dim' }, 'None found.'));
    };
    const failed = (box) => (e) => box.replaceChildren(h('p', { className: 'error' }, e.message));
    showServers().catch(failed(others));
    // Keep looking, so a browser opened after this page shows up by itself.
    while (alive()) {
      await showSessions().catch(failed(here));
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  async function choose(s, item) {
    targetDevice = s.DeviceId;
    stopped = null;
    store.set('target', targetDevice);
    session = null;
    await refreshSession().catch((e) => toast(e.message));
    // A message in that browser confirms the right one was picked.
    if (session) post(`/Sessions/${session.Id}/Message`, null, { Header: 'Phone Remote', Text: 'Phone connected', TimeoutMs: 3000 }).catch(() => {});
    if (item && session && nowPlaying()?.Id !== item.Id) {
      await play(item, item.UserData?.PlaybackPositionTicks || 0);
      return;
    }
    location.hash = nowPlaying() ? '#/now' : '#/home';
  }

  async function homeView(view, alive) {
    const userId = auth.userId;
    const [resume, nextUp, libraries] = await Promise.all([
      get('/UserItems/Resume', { userId, limit: 12, mediaTypes: 'Video' }),
      get('/Shows/NextUp', { userId, limit: 12, enableResumable: false }),
      get('/UserViews', { userId })
    ]);
    if (!alive()) return;
    const strip = (title, items) => items.length && view.append(h('h2', null, title), h('div', { className: 'strip wide' }, items.map((i) => card(i, true))));
    strip('Continue watching', resume.Items);
    strip('Next up', nextUp.Items);
    view.append(h('h2', null, 'Libraries'), h('div', { className: 'grid wide' }, libraries.Items.map((i) => card(i, true))));
  }

  /** Appends pages of items while the end of the list is in sight. */
  function pagedGrid(view, alive, query, wide) {
    const grid = h('div', { className: 'grid' + (wide ? ' wide' : '') });
    const more = h('p', { className: 'dim' }, 'Loading…');
    view.append(grid, more);
    let loading = false;
    const observer = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting || loading) return;
      loading = true;
      try {
        const page = await get('/Items', { userId: auth.userId, startIndex: grid.childElementCount, limit: 60, ...query });
        if (!alive()) { observer.disconnect(); return; }
        grid.append(...page.Items.map((i) => card(i, wide)));
        observer.disconnect();
        if (page.Items.length && grid.childElementCount < page.TotalRecordCount) observer.observe(more);
        else if (grid.childElementCount) more.remove();
        else more.textContent = 'Nothing here.';
      } catch (e) {
        observer.disconnect();
        more.textContent = e.message;
      }
      loading = false;
    }, { rootMargin: '600px' });
    observer.observe(more);
  }
  async function browseView(view, alive, id) {
    const parent = await get('/Items/' + id, { userId: auth.userId });
    if (!alive()) return;
    view.append(h('h1', null, parent.Name));
    if (parent.Type === 'Series' || parent.Type === 'Season') {
      const seriesId = parent.Type === 'Series' ? id : parent.SeriesId;
      const result = parent.Type === 'Series'
        ? await get(`/Shows/${id}/Seasons`, { userId: auth.userId })
        : await get(`/Shows/${seriesId}/Episodes`, { userId: auth.userId, seasonId: id, isMissing: false });
      if (!alive()) return;
      const wide = parent.Type === 'Season';
      view.append(h('div', { className: 'grid' + (wide ? ' wide' : '') }, result.Items.map((i) => card(i, wide))));
      return;
    }
    const type = { movies: 'Movie', tvshows: 'Series', musicvideos: 'MusicVideo' }[parent.CollectionType];
    pagedGrid(view, alive, {
      parentId: id, includeItemTypes: type, recursive: type ? true : null,
      sortBy: type ? 'SortName' : 'IsFolder,SortName', sortOrder: 'Ascending'
    }, !type && parent.Type !== 'BoxSet' && parent.CollectionType !== 'boxsets');
  }
  function searchView(view, alive) {
    const results = h('div');
    let timer;
    let current = 0;
    const input = h('input', {
      type: 'search', placeholder: 'Movies, shows, episodes', 'aria-label': 'Search',
      oninput: () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          const mine = ++current;
          results.replaceChildren();
          const searchTerm = input.value.trim();
          if (searchTerm) pagedGrid(results, () => alive() && mine === current, { searchTerm, recursive: true, includeItemTypes: 'Movie,Series,Episode,Video,MusicVideo' });
        }, 300);
      }
    });
    view.append(input, h('br'), h('br'), results);
    input.focus();
  }
  async function itemView(view, alive, id) {
    const item = await get('/Items/' + id, { userId: auth.userId });
    if (!alive()) return;
    const src = image(item, true, 900);
    const resumeAt = item.UserData?.PlaybackPositionTicks;
    view.append(src ? h('img', { className: 'hero', src, alt: '' }) : '', h('h1', { style: 'margin-top:16px' }, item.Name),
      h('p', { className: 'dim' }, [subtitle(item), item.RunTimeTicks && time(item.RunTimeTicks), item.OfficialRating].filter(Boolean).join(' · ')),
      resumeAt ? h('button', { className: 'primary', onclick: () => play(item, resumeAt) }, 'Resume from ' + time(resumeAt)) : '',
      h('button', { className: resumeAt ? 'secondary' : 'primary', onclick: () => play(item, 0) }, resumeAt ? 'Play from the start' : 'Play'),
      h('p', null, item.Overview || ''));
  }

  let now = null; // elements of the open controller, updated in place so dragging is never interrupted
  function nowView(view) {
    now = {
      dragging: false,
      art: h('div', { className: 'art' }), title: h('h1'), sub: h('p', { className: 'dim' }),
      seek: h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Position' }), at: h('span'), end: h('span'),
      prev: iconButton('prev', 'Previous', () => changeTrack('PreviousTrack')),
      play: iconButton('play', 'Play', togglePlay, 'play'),
      next: iconButton('next', 'Next', () => changeTrack('NextTrack')),
      mute: iconButton('volume', 'Mute', () => command('ToggleMute')),
      volume: h('input', { type: 'range', min: 0, max: 100, 'aria-label': 'Volume' }),
      audio: h('select', { onchange() { command('SetAudioStreamIndex', { Index: this.value }); } }),
      subs: h('select', { onchange() { command('SetSubtitleStreamIndex', { Index: this.value }); } })
    };
    const n = now;
    const dragTicks = () => n.seek.value / 1000 * (nowPlaying()?.RunTimeTicks || 0);
    n.seek.oninput = () => { n.dragging = true; n.at.textContent = time(dragTicks()); };
    n.seek.onchange = () => { n.dragging = false; if (nowPlaying()) seek(dragTicks()); };
    n.volume.oninput = () => { n.volumeHold = Date.now() + 2000; };
    n.volume.onchange = () => { n.volumeHold = Date.now() + 2000; command('SetVolume', { Volume: n.volume.value }); };
    n.idle = h('p', { className: 'dim' });
    n.body = h('div', null, n.seek, h('div', { className: 'times small dim' }, n.at, n.end),
      h('div', { className: 'controls' }, n.prev, iconButton('rewind', 'Back 10 seconds', () => skip(-10)), n.play,
        iconButton('forward', 'Forward 30 seconds', () => skip(30)), n.next),
      h('div', { className: 'volume' }, n.mute, n.volume,
        iconButton('full', 'Full screen', () => command('ToggleFullscreen')), iconButton('stop', 'Stop', stop)),
      h('div', { className: 'tracks' }, h('label', null, 'Audio', n.audio), h('label', null, 'Subtitles', n.subs)));
    view.append(h('div', { className: 'now' }, n.art, n.title, n.sub, n.idle, n.body));
    update();
  }
  function fillSelect(select, streams, selected, none) {
    const options = streams.map((s) => [s.Index, s.DisplayTitle || s.Language || 'Track ' + s.Index]);
    if (none) options.unshift([-1, 'Off']);
    const key = JSON.stringify(options);
    if (select.dataset.key !== key) {
      select.dataset.key = key;
      select.replaceChildren(...options.map(([value, label]) => h('option', { value }, label)));
    }
    select.disabled = options.length < 2;
    if (document.activeElement !== select) select.value = String(selected ?? -1);
  }
  function update() {
    const item = nowPlaying();
    const target = $('top').querySelector('.target');
    if (target) {
      target.classList.toggle('on', !!session);
      target.lastChild.textContent = session ? session.DeviceName : targetDevice ? 'Browser not connected' : 'Choose a browser';
    }
    const onNow = !!now?.title.isConnected;
    if (item) {
      starting = false;
      lastPlaying = Date.now();
    } else if (onNow && session && Date.now() > Math.max(waitUntil, lastPlaying + 3000)) {
      if (starting) toast('It did not start on ' + session.DeviceName);
      starting = false;
      showLibrary();
      return;
    }
    $('mini').hidden = !auth || !item || onNow;
    if (!$('mini').hidden) {
      if (!$('mini').firstChild) {
        $('mini').append(h('button', { className: 'open', onclick: () => { location.hash = '#/now'; } }, h('div', { className: 'clip' }), h('div', { className: 'clip small dim' })),
          iconButton('play', 'Play', togglePlay), iconButton('next', 'Next', () => changeTrack('NextTrack')));
      }
      const [open, toggle] = $('mini').children;
      open.firstChild.textContent = item.Name;
      open.lastChild.textContent = subtitle(item) || time(position());
      setIcon(toggle, session.PlayState.IsPaused ? 'play' : 'pause', session.PlayState.IsPaused ? 'Play' : 'Pause');
    }
    if (!onNow) return;

    const n = now;
    n.body.hidden = !item;
    n.idle.textContent = item ? '' : session ? 'Loading…' : 'That browser is not connected. Open Jellyfin there, or choose another.';
    n.title.textContent = item ? item.Name : '';
    n.sub.textContent = item ? subtitle(item) : '';
    if (n.shown !== (item?.Id || '')) {
      n.shown = item?.Id || '';
      const src = item && image(item, true, 900);
      n.art.replaceChildren(icon('screen'), src ? h('img', { src, alt: '' }) : '');
    }
    if (!item) return;
    const state = session.PlayState;
    if (!n.dragging) {
      n.seek.value = item.RunTimeTicks ? position() / item.RunTimeTicks * 1000 : 0;
      n.at.textContent = time(position());
    }
    n.seek.disabled = !state.CanSeek || !item.RunTimeTicks;
    n.end.textContent = item.RunTimeTicks ? time(item.RunTimeTicks) : '';
    setIcon(n.play, state.IsPaused ? 'play' : 'pause', state.IsPaused ? 'Play' : 'Pause');
    n.prev.disabled = n.next.disabled = session.NowPlayingQueue?.length === 1;
    setIcon(n.mute, state.IsMuted ? 'muted' : 'volume', state.IsMuted ? 'Unmute' : 'Mute');
    if (state.VolumeLevel != null && !(Date.now() < n.volumeHold)) n.volume.value = state.VolumeLevel;
    const streams = item.MediaStreams || [];
    fillSelect(n.audio, streams.filter((s) => s.Type === 'Audio'), state.AudioStreamIndex);
    fillSelect(n.subs, streams.filter((s) => s.Type === 'Subtitle'), state.SubtitleStreamIndex, true);
  }

  // ---- routing ----
  const VIEWS = { login: loginView, devices: devicesView, play: devicesView, home: homeView, browse: browseView, search: searchView, item: itemView, now: nowView };
  // How many pages of the remote are behind this one. Kept in the history entry, because history.length also counts
  // the pages of the Jellyfin app this may be lying over.
  let depth = 0;
  let replacing = false;
  function trackDepth() {
    if (history.state?.depth == null) history.replaceState({ depth: depth + (replacing ? 0 : 1) }, '');
    replacing = false;
    depth = history.state.depth;
  }
  /** Goes back within the remote. False on its first page; menu.js then closes it. */
  function goBack() {
    if (depth < 1) return false;
    history.back();
    return true;
  }
  window.phoneRemoteBack = goBack;
  /** Takes the place of the empty controller, so that going back does not return to it. */
  function showLibrary() {
    if (replacing) return;
    replacing = true;
    location.replace('#/home');
  }
  async function render() {
    const mine = ++renderId;
    const alive = () => mine === renderId;
    let [, name, id] = location.hash.split('/');
    if (!auth) name = 'login';
    else if (!VIEWS[name] || name === 'login') name = 'devices'; // always start with the list
    const view = $('view');
    view.replaceChildren();
    window.scrollTo(0, 0);
    $('top').replaceChildren();
    if (auth) {
      $('top').append(
        depth < 1 && (name === 'devices' || name === 'play') ? h('span', { className: 'icon' }) : iconButton('back', 'Back', () => { if (!goBack()) location.hash = '#/devices'; }),
        h('button', { className: 'target', onclick: () => { location.hash = '#/devices'; } }, icon('screen'), h('span', { className: 'clip' })),
        iconButton('search', 'Search', () => { location.hash = '#/search'; }));
    }
    const jellyfin = jellyfinPage();
    if (jellyfin) $('top').append(iconButton('close', 'Back to Jellyfin', () => jellyfin.PhoneRemoteOverlay.close()));
    update();
    try {
      await VIEWS[name](view, alive, id);
    } catch (e) {
      if (alive()) view.append(h('p', { className: 'error' }, e.message), h('button', { className: 'secondary', onclick: render }, 'Try again'));
    }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshSession().catch(() => {}); });
  setInterval(() => { if (!document.hidden && nowPlaying()) update(); }, 500);
  (async function start() {
    auth = await sharedAuth() || store.get('auth');
    if (history.state?.depth == null) history.replaceState({ depth: 0 }, '');
    depth = history.state.depth;
    window.addEventListener('hashchange', () => { trackDepth(); render(); });
    render();
    for (;;) {
      if (!document.hidden) await refreshSession().catch(() => {});
      await new Promise((r) => setTimeout(r, 1000));
    }
  })();
})();
