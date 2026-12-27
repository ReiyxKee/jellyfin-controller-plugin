using System.Text;

namespace Jellyfin.Plugin.PhoneRemote.Discovery;

/// <summary>A server that has this plugin and answered a scan.</summary>
public record RemoteServer(string Id, string Name, string Address);

internal static class ScanProtocol
{
    /// <summary>UDP port; next to Jellyfin's own discovery port, 7359.</summary>
    public const int Port = 7360;

    /// <summary>Only this exact datagram is answered, so ordinary Jellyfin discovery never matches.</summary>
    public static readonly byte[] Request = Encoding.ASCII.GetBytes("JELLYFIN-PHONE-REMOTE/1 SCAN");
}
