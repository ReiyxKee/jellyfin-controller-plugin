# Jellyfin Phone Remote

A Jellyfin server plugin that turns your phone into a remote for Jellyfin playing in a web browser.
Built for and tested on Jellyfin **10.11.5**.

## Use

1. Open Jellyfin in the browser on your computer and sign in.
2. On your phone, open `http://<server>:8096/PhoneRemote`, or scan the QR code in
   **Dashboard > Phone Remote**. Sign in with your password or Quick Connect.
3. Pick the browser from the list. It shows "Phone connected" so you know it is the right one.
4. Choose a video. The controller has play/pause, back 10 s, forward 30 s, a seek bar, previous/next,
   volume, mute, full screen, stop, audio track and subtitles.

Add the page to your phone's home screen to open it like an app.

## Install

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

- Browsers block video until the page has been clicked once. If a video does not start, click inside
  Jellyfin on the computer.
- Browsers may refuse full screen when it is requested from a phone.
- Controlling another user's browser needs the "Allow remote control of other users" permission.
- Previous/next use the other episodes of the show, or the other videos in the same folder.

`Web/qrcode.js` is [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 1.4.4 (MIT).
