using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.PhoneRemote.Configuration;

public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>Gets or sets a value indicating whether this server answers scans from other phone remotes.</summary>
    public bool ListenForScans { get; set; } = true;
}
