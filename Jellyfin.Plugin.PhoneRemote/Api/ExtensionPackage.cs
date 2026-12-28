using System.IO.Compression;
using System.Reflection;

namespace Jellyfin.Plugin.PhoneRemote.Api;

/// <summary>Zips the Chrome extension (chrome-extension/ in the repository), which is embedded in the plugin.</summary>
public static class ExtensionPackage
{
    private const string Prefix = "PhoneRemote.Extension.";

    public static byte[] Create(Assembly assembly)
    {
        using var output = new MemoryStream();
        using (var zip = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var name in assembly.GetManifestResourceNames().Where(n => n.StartsWith(Prefix, StringComparison.Ordinal)))
            {
                using var source = assembly.GetManifestResourceStream(name)!;
                using var target = zip.CreateEntry("jellyfin-rc-chrome-plugin/" + name[Prefix.Length..]).Open();
                source.CopyTo(target);
            }
        }

        return output.ToArray();
    }
}
