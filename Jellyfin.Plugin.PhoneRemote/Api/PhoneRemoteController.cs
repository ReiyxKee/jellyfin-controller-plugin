using Jellyfin.Plugin.PhoneRemote.Discovery;
using MediaBrowser.Controller;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.PhoneRemote.Api;

/// <summary>
/// Serves the phone page and the scan. Everything else the page does goes through
/// Jellyfin's own API with the signed-in user's token, so Jellyfin's permissions apply.
/// </summary>
[ApiController]
[Route("PhoneRemote")]
public class PhoneRemoteController(LanScanner scanner, IServerApplicationHost appHost) : ControllerBase
{
    private static readonly Dictionary<string, string> _files = new()
    {
        ["index.html"] = "text/html; charset=utf-8",
        ["extension.html"] = "text/html; charset=utf-8",
        ["app.js"] = "text/javascript; charset=utf-8",
        ["menu.js"] = "text/javascript; charset=utf-8",
        ["app.css"] = "text/css; charset=utf-8",
        ["qrcode.js"] = "text/javascript; charset=utf-8",
        ["icon.svg"] = "image/svg+xml",
        ["manifest.webmanifest"] = "application/manifest+json"
    };

    [HttpGet]
    [AllowAnonymous]
    public ActionResult Index() => Asset("index.html");

    [HttpGet("Assets/{name}")]
    [AllowAnonymous]
    public ActionResult Asset(string name)
    {
        if (!_files.TryGetValue(name, out var contentType)
            || typeof(Plugin).Assembly.GetManifestResourceStream("PhoneRemote.Web." + name) is not { } stream)
        {
            return NotFound();
        }

        Response.Headers.CacheControl = "no-cache";
        return File(stream, contentType);
    }

    /// <summary>How to install the Chrome extension.</summary>
    [HttpGet("Extension")]
    [AllowAnonymous]
    public ActionResult Extension() => Asset("extension.html");

    [HttpGet("Extension/Download")]
    [AllowAnonymous]
    public ActionResult DownloadExtension()
        => File(ExtensionPackage.Create(typeof(Plugin).Assembly), "application/zip", $"jellyfin-rc-chrome-plugin_{typeof(Plugin).Assembly.GetName().Version}.zip");

    /// <summary>Lists servers on the local network that run this plugin and are listening.</summary>
    [HttpGet("Scan")]
    [Authorize]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public async Task<ActionResult<IEnumerable<RemoteServer>>> Scan(CancellationToken cancellationToken)
        => Ok(await scanner.ScanAsync(HttpContext.Connection.RemoteIpAddress?.MapToIPv4(), cancellationToken).ConfigureAwait(false));

    /// <summary>Gets this server's LAN address, for when the dashboard is open on localhost.</summary>
    [HttpGet("LanAddress")]
    [Authorize]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<RemoteServer> LanAddress()
    {
        // Jellyfin's own choice can be a virtual adapter; ask for the address the router's network would use.
        var router = LanInterface.GetAll().Select(i => i.Gateway).FirstOrDefault(g => g is not null);
        var address = router is null ? appHost.GetApiUrlForLocalAccess() : appHost.GetSmartApiUrl(router);
        return Ok(new RemoteServer(appHost.SystemId, appHost.FriendlyName, address));
    }
}
