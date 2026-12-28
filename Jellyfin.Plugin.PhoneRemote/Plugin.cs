using Jellyfin.Plugin.PhoneRemote.Configuration;
using Jellyfin.Plugin.PhoneRemote.Discovery;
using Jellyfin.Plugin.PhoneRemote.Menu;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.PhoneRemote;

public class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
{
    public Plugin(IApplicationPaths applicationPaths, IXmlSerializer xmlSerializer)
        : base(applicationPaths, xmlSerializer)
    {
        Instance = this;
    }

    public static Plugin? Instance { get; private set; }

    public override string Name => "Phone Remote";

    public override string Description => "Control Jellyfin playing in a browser from your phone.";

    public override Guid Id => Guid.Parse("7f3a4c52-0d1e-4b7c-9a55-3c1f6be2d9a4");

    public IEnumerable<PluginPageInfo> GetPages() =>
    [
        new PluginPageInfo
        {
            Name = "PhoneRemote",
            DisplayName = "Phone Remote",
            EmbeddedResourcePath = "PhoneRemote.configPage.html",
            EnableInMainMenu = true,
            MenuIcon = "settings_remote"
        }
    ];
}

public class PluginServiceRegistrator : IPluginServiceRegistrator
{
    public void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost)
    {
        serviceCollection.AddSingleton<LanScanner>();
        serviceCollection.AddHostedService<ScanListener>();
        serviceCollection.AddTransient<IStartupFilter, MenuInjectionStartupFilter>();
    }
}
