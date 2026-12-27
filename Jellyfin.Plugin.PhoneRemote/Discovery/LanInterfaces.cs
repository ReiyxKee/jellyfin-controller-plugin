using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace Jellyfin.Plugin.PhoneRemote.Discovery;

/// <summary>An IPv4 address of this machine, with the router of its network if there is one.</summary>
internal sealed record LanInterface(IPAddress Address, IPAddress Mask, IPAddress? Gateway)
{
    public IPAddress Broadcast => new(Address.GetAddressBytes().Zip(Mask.GetAddressBytes(), (a, m) => (byte)(a | ~m)).ToArray());

    /// <summary>
    /// Ranks how likely a phone can reach this network: the phone's own network first, then
    /// networks with a router. Virtual machine and similar adapters have neither.
    /// </summary>
    public int Rank(IPAddress? phone)
        => phone is not null && new IPNetwork(Masked(Address), PrefixLength).Contains(phone) ? 2 : Gateway is null ? 0 : 1;

    private int PrefixLength => Mask.GetAddressBytes().Sum(b => int.PopCount(b));

    private IPAddress Masked(IPAddress ip) => new(ip.GetAddressBytes().Zip(Mask.GetAddressBytes(), (a, m) => (byte)(a & m)).ToArray());

    public static IReadOnlyList<LanInterface> GetAll()
        => NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
            .Select(n => n.GetIPProperties())
            .SelectMany(p =>
            {
                var gateway = p.GatewayAddresses.Select(g => g.Address)
                    .FirstOrDefault(g => g.AddressFamily == AddressFamily.InterNetwork && !g.Equals(IPAddress.Any));
                return p.UnicastAddresses
                    .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork)
                    .Select(a => new LanInterface(a.Address, a.IPv4Mask, gateway));
            })
            .ToArray();
}
