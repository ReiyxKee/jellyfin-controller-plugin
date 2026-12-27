using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.PhoneRemote.Discovery;

/// <summary>Finds servers running this plugin. The server scans because a web page cannot send UDP.</summary>
public class LanScanner(ILogger<LanScanner> logger)
{
    private static readonly TimeSpan _listenTime = TimeSpan.FromSeconds(1.5);

    /// <param name="phone">Address of the phone; a server answering on several networks is listed on the phone's.</param>
    /// <param name="cancellationToken">Stops the scan.</param>
    /// <returns>Each server once, by name.</returns>
    public async Task<IReadOnlyCollection<RemoteServer>> ScanAsync(IPAddress? phone, CancellationToken cancellationToken)
    {
        var replies = new ConcurrentBag<(int Rank, RemoteServer Server)>();
        await Task.WhenAll(LanInterface.GetAll().Select(i => ScanFromAsync(i, i.Rank(phone), replies, cancellationToken))).ConfigureAwait(false);
        return replies
            .GroupBy(r => r.Server.Id)
            .Select(g => g.MaxBy(r => r.Rank).Server)
            .OrderBy(s => s.Name, StringComparer.OrdinalIgnoreCase)
            .ToArray();
    }

    private async Task ScanFromAsync(
        LanInterface local,
        int rank,
        ConcurrentBag<(int Rank, RemoteServer Server)> replies,
        CancellationToken cancellationToken)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(_listenTime);
        try
        {
            using var udp = new UdpClient(new IPEndPoint(local.Address, 0)) { EnableBroadcast = true };
            await udp.SendAsync(ScanProtocol.Request, new IPEndPoint(local.Broadcast, ScanProtocol.Port), timeout.Token).ConfigureAwait(false);
            while (true)
            {
                var reply = await udp.ReceiveAsync(timeout.Token).ConfigureAwait(false);
                if (Parse(reply.Buffer) is { } server)
                {
                    replies.Add((rank, server));
                }
            }
        }
        catch (OperationCanceledException)
        {
            // The listening window is over.
        }
        catch (SocketException ex)
        {
            logger.LogDebug(ex, "Could not scan from {Address}", local.Address);
        }
    }

    private static RemoteServer? Parse(byte[] data)
    {
        try
        {
            var server = JsonSerializer.Deserialize<RemoteServer>(data);
            return server is { Id: not null, Name: not null }
                && Uri.TryCreate(server.Address, UriKind.Absolute, out var uri)
                && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)
                ? server
                : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
