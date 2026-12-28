# Jellyfin Phone Remote

A Jellyfin server plugin that turns your phone into a remote for Jellyfin playing in a web browser.
Built for and tested on Jellyfin **10.11.5**.

## Use

1. Open Jellyfin in the browser on your computer and sign in.
2. On your phone, do one of these:
   - In the Jellyfin app or web page, tap **Remote Play** in the menu or at the top of the home page.
     The remote opens over Jellyfin, already signed in; the X takes you back.
     To play something right away, choose **Remote Play** in the ⋯ menu of an episode or movie, then tap a browser.
   - Open `http://<server>:8096/PhoneRemote`, or scan the QR code in **Dashboard > Phone Remote**. If you are signed in
     to Jellyfin in that browser at the same address, the remote uses that sign-in. Otherwise sign in once with your
     password or Quick Connect.
3. Tap the browser in the list, which opens every time. It shows "Phone connected" so you know it is the right one.
4. Choose a video. An episode plays as soon as you tap it, from where you left off. The controller has
   play/pause, back 10 s, forward 30 s, a seek bar, previous/next, volume, mute, full screen, stop, audio track
   and subtitles.

Add the page to your phone's home screen to open it like an app.

## Install

### From the plugin repository (recommended)

1. Jellyfin → **Dashboard → Plugins → Repositories → +**, and pick a channel:

   | Channel | Name | URL |
   | --- | --- | --- |
   | **Stable** | `Phone Remote` | `https://raw.githubusercontent.com/ReiyxKee/jellyfin-controller-plugin/manifest/manifest.json` |
   | **Experimental** (stable + test builds) | `Phone Remote (experimental)` | `https://raw.githubusercontent.com/ReiyxKee/jellyfin-controller-plugin/manifest/manifest-experimental.json` |

   Add only one of them.
2. **Catalog → Phone Remote → Install**, then restart Jellyfin.

If you installed it by hand before, delete that folder from the `plugins` folder first.

### Manually

1. Run `./build.ps1` (needs the .NET SDK, 9 or later), or use an existing `PhoneRemote_<version>.zip`.
2. Unpack the zip into the server's `plugins` folder, so that you have
   `plugins/PhoneRemote_1.0.0.0/Jellyfin.Plugin.PhoneRemote.dll`:
   - Linux package: `/var/lib/jellyfin/plugins`
   - Docker: `/config/plugins` (`/config/data/plugins` in some images)
   - Windows: `%ProgramData%\Jellyfin\Server\plugins`
3. Restart Jellyfin.

On Linux the folder must be writable by the user Jellyfin runs as.

## How the scan works

- **Browsers** come from Jellyfin's list of sessions that your account may control.
- **Other servers** are found by a broadcast on UDP port 7360. Only servers with this plugin, and with
  "Listen for scans" on, answer it. The server sends the broadcast because a web page cannot.

Docker's default bridge network blocks broadcasts, so finding *other* servers needs host networking.
Controlling browsers on the same server works either way.

## Good to know

- The home button and menu entries come from a script the plugin adds to Jellyfin's `index.html` while serving it; no file is changed.
  After installing or updating, reload Jellyfin (or restart the app) to see it.
- Browsers do not let a remote start video or full screen until someone clicks the page. When that happens, Jellyfin on
  the computer asks "Let your phone control this screen?". One click on **Allow** covers video until the page is
  reloaded, and keeps full screen on between videos. After leaving full screen, going back in asks again.
  With **Don't ask again** the question becomes a small note; the browser still needs the click itself.
  To avoid the click, install the Chrome extension below.
- Controlling another user's browser needs the "Allow remote control of other users" permission.
- Previous/next use the other episodes of the show, or the other videos in the same folder.

`Web/qrcode.js` is [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 1.4.4 (MIT).

## Chrome extension (optional)

Install it on the computer that plays the video, and the phone can play and use full screen there without a click. Open
`http://<server>:8096/PhoneRemote/Extension` for the download and the steps, or take `jellyfin-rc-chrome-plugin_<version>.zip` from the
[latest release](https://github.com/ReiyxKee/jellyfin-controller-plugin/releases/latest). Then click its icon on your
Jellyfin page and approve Chrome's popup; it only acts on sites approved that way.

To stand in for the click it uses Chrome's debugger access, for a moment and once per page load. Chrome shows a
"started debugging this browser" bar meanwhile, and lists the extension as able to read all sites.

The source is in `chrome-extension/`.

## Developing

`sudo ./dev.sh` builds the plugin, installs it into the local Jellyfin docker container and restarts Jellyfin, without
GitHub or a release. The defaults fit `~/Servers/docker-jellyfin` on port 7001; override them with `JF_CONFIG`, `JF_URL`,
`JF_CONTAINER`, `JF_KEY_FILE` or `DEV_VERSION`. The restart interrupts anyone who is watching.

## Releasing (maintainers)

Work and tag on SCM-Manager; the sync copies everything to GitHub, where the release is built.

```bash
git tag v1.0.0 && git push origin v1.0.0              # stable       -> 1.0.0.0, both manifests
git tag v1.0.0-exp.1 && git push origin v1.0.0-exp.1  # experimental -> 1.0.0.1, experimental manifest only
```

Number experimental builds after the stable release they build on (`v<last stable>-exp.N`), so the next stable
release is higher than all of them. Versions must increase. Push at most three tags at a time, or GitHub starts no builds.

GitHub Actions publishes a GitHub Release with the plugin and Chrome extension zips and updates the manifests on the `manifest` branch
(`.github/workflows/release.yml`). Leave that branch to the workflow.

## License

[MIT](LICENSE), copyright (c) 2026 Reiyx.

The compiled plugin is built against Jellyfin's GPL-3.0 packages, so treat the DLL as a whole as GPL-3.0. The source code
and the Chrome extension are MIT.
