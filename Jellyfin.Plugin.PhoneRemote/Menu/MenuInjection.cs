using System.Text;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Microsoft.Net.Http.Headers;

namespace Jellyfin.Plugin.PhoneRemote.Menu;

/// <summary>Puts <see cref="MenuInjectionMiddleware"/> in front of Jellyfin's own pipeline, static files included.</summary>
public sealed class MenuInjectionStartupFilter : IStartupFilter
{
    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
        app.UseMiddleware<MenuInjectionMiddleware>();
        next(app);
    };
}

/// <summary>
/// Adds Web/menu.js to jellyfin-web's index.html as it is served; nothing on disk changes.
/// The script puts "Phone Remote" in the sidebar's Administration section.
/// </summary>
public sealed class MenuInjectionMiddleware(RequestDelegate next, ILogger<MenuInjectionMiddleware> logger)
{
    // Relative to /web/index.html, so a Jellyfin base URL keeps working.
    private const string Tag = "<script defer src=\"../PhoneRemote/Assets/menu.js\"></script>";

    public async Task InvokeAsync(HttpContext context)
    {
        var path = context.Request.Path.Value ?? string.Empty;
        if (!HttpMethods.IsGet(context.Request.Method)
            || !(path.EndsWith("/web/", StringComparison.OrdinalIgnoreCase) || path.EndsWith("/web/index.html", StringComparison.OrdinalIgnoreCase)))
        {
            await next(context).ConfigureAwait(false);
            return;
        }

        // Ask for the plain, whole page: no compression, and no 304 for a copy without the tag.
        context.Request.Headers.Remove(HeaderNames.AcceptEncoding);
        context.Request.Headers.Remove(HeaderNames.IfNoneMatch);
        context.Request.Headers.Remove(HeaderNames.IfModifiedSince);
        context.Request.Headers.Remove(HeaderNames.Range);

        var original = context.Response.Body;
        using var buffer = new MemoryStream();
        context.Response.Body = buffer;
        try
        {
            await next(context).ConfigureAwait(false);
        }
        finally
        {
            context.Response.Body = original;
        }

        var bytes = buffer.ToArray();
        if (context.Response.StatusCode == StatusCodes.Status200OK
            && context.Response.ContentType?.Contains("html", StringComparison.OrdinalIgnoreCase) == true
            && !context.Response.Headers.ContainsKey(HeaderNames.ContentEncoding))
        {
            var html = Encoding.UTF8.GetString(bytes);
            var end = html.LastIndexOf("</body>", StringComparison.OrdinalIgnoreCase);
            if (end >= 0)
            {
                bytes = Encoding.UTF8.GetBytes(html.Insert(end, Tag));
                context.Response.Headers.Remove(HeaderNames.ETag);
                context.Response.Headers.Remove(HeaderNames.LastModified);
                context.Response.Headers.CacheControl = "no-cache";
                context.Response.ContentLength = bytes.Length;
            }
            else
            {
                logger.LogWarning("No </body> in Jellyfin's index.html; the Phone Remote menu entry was not added");
            }
        }

        if (bytes.Length > 0)
        {
            await original.WriteAsync(bytes, context.RequestAborted).ConfigureAwait(false);
        }
    }
}
