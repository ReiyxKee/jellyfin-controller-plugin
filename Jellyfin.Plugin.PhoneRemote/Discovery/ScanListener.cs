using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using MediaBrowser.Common.Net;
using MediaBrowser.Controller;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.PhoneRemote.Discovery;

/// <summary>Answers scan datagrams from the local network.</summary>
public class ScanListener(
    IServerApplicationHost appHost,
    INetworkManager networkManager,
    ILogger<ScanListener> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var udp = new UdpClient(AddressFamily.InterNetwork);
        try
        {
            udp.Client.Bind(new IPEndPoint(IPAddress.Any, ScanProtocol.Port));
        }
        catch (SocketException ex)
        {
            logger.LogError(ex, "UDP port {Port} is unavailable; other servers will not find this one", ScanProtocol.Port);
            return;
        }

        logger.LogInformation("Listening for phone remote scans on UDP port {Port}", ScanProtocol.Port);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var packet = await udp.ReceiveAsync(stoppingToken).ConfigureAwait(false);
                if (Plugin.Instance?.Configuration.ListenForScans != true
                    || !packet.Buffer.AsSpan().SequenceEqual(ScanProtocol.Request)
                    || !networkManager.IsInLocalNetwork(packet.RemoteEndPoint.Address))
                {
                    continue;
                }

                var reply = new RemoteServer(
                    appHost.SystemId,
                    appHost.FriendlyName,
                    appHost.GetSmartApiUrl(packet.RemoteEndPoint.Address));
                await udp.SendAsync(JsonSerializer.SerializeToUtf8Bytes(reply), packet.RemoteEndPoint, stoppingToken).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch (SocketException ex)
            {
                // Windows reports an unreachable earlier recipient here; the socket stays usable.
                logger.LogDebug(ex, "Scan socket error");
                await Task.Delay(100, CancellationToken.None).ConfigureAwait(false);
            }
        }
    }
}
