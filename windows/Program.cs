using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Reflection;
using System.Text.Json;

namespace WsTodo;

internal static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        bool test = args.Contains("--smoke-test");
        if (test) Environment.ExitCode = 1;
        using var instance = new Mutex(true, @"Local\io.github.wings2612.wstodo", out var first);
        if (!first)
        {
            MessageBox.Show("Ws To-Do 已在运行，请从任务栏打开。", "Ws To-Do");
            return;
        }
        var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "WsTodo");
        if (test) folder = Directory.CreateTempSubdirectory("WsTodo-test-").FullName;
        try
        {
            Directory.CreateDirectory(folder);
            using var store = new Store(test ? ":memory:" : Path.Combine(folder, "ws.sqlite"));
            using var window = new MainWindow(folder, store, test);
            Application.Run(window);
        }
        catch (Exception)
        {
            if (test) return;
            MessageBox.Show("无法打开本地数据，请检查磁盘空间和目录访问权限。\n" + folder, "Ws To-Do");
        }
    }
}

internal sealed class MainWindow : Form
{
    private const string Origin = "https://wstodo.invalid/";
    private const string Home = Origin + "index.html";
    private readonly WebView2 view = new() { Dock = DockStyle.Fill };
    private readonly Dictionary<string,string> assets = Assembly.GetExecutingAssembly()
        .GetManifestResourceNames().Select(name => (name, path: name.Replace('\\','/')))
        .Where(item => item.path.StartsWith("web/", StringComparison.Ordinal))
        .ToDictionary(item => Origin + item.path[4..], item => item.name);

    private readonly bool testing;
    public MainWindow(string folder, Store store, bool test)
    {
        testing = test;
        Text = "Ws To-Do";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(1100, 760);
        MinimumSize = new Size(430, 460);
        Controls.Add(view);
        Shown += async (_, _) =>
        {
            try
            {
                var options = new CoreWebView2EnvironmentOptions("--disable-background-networking --disable-sync --disable-features=msEdgeWritingAssistance");
                var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(folder, "WebView2"), options);
                if (IsDisposed) return;
                await view.EnsureCoreWebView2Async(environment);
                var core = view.CoreWebView2;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.AreHostObjectsAllowed = false;
                core.Settings.IsPasswordAutosaveEnabled = false;
                core.Settings.IsGeneralAutofillEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                view.AllowExternalDrop = false;
                core.NavigationStarting += (_, e) => e.Cancel = e.Uri != Home;
                core.NewWindowRequested += (_, e) => e.Handled = true;
                core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
                core.DownloadStarting += (_, e) => e.Cancel = true;
                core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
                    CoreWebView2WebResourceRequestSourceKinds.All);
                core.WebResourceRequested += (_, e) => Serve(environment, e);
                core.WebMessageReceived += (_, e) => Reply(core, store, e);
                if (testing) core.NavigationCompleted += async (_, e) =>
                {
                    if (e.IsSuccess) await CheckStartup(core);
                    else { Environment.ExitCode = 4; Close(); }
                };
                core.Navigate(Home);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                Fail("请先安装 Microsoft Edge WebView2 运行时，再打开 Ws To-Do。");
            }
            catch (Exception)
            {
                Fail("无法初始化界面，请更新 WebView2 运行时并检查本机目录权限。");
            }
        };
        Activated += async (_, _) =>
        {
            if (view.CoreWebView2?.Source != Home) return;
            try { await view.ExecuteScriptAsync("window.wsResume?.()"); }
            catch (InvalidOperationException) { /* Closing the window. */ }
        };
    }

    private void Fail(string text)
    {
        if (IsDisposed) return;
        if (testing) { Environment.ExitCode = 2; Close(); return; }
        MessageBox.Show(this, text, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
        Close();
    }

    // Exercise the real renderer and SQLite message bridge with isolated data.
    private async Task CheckStartup(CoreWebView2 core)
    {
        Environment.ExitCode = 5;
        try
        {
            for (int i = 0; i < 60; i++)
            {
                if (await core.ExecuteScriptAsync("!!document.querySelector('.hero')") == "true")
                {
                    Environment.ExitCode = 6;
                    await core.ExecuteScriptAsync("""
                        (async () => {
                          if (dialog.open || state.tasks.length ||
                              state.habits.length || fixedTasks.size || Object.keys(state.plans).length) return;
                          await document.querySelector('#avatar img').decode();
                          document.querySelector('[data-page="1"]').click();
                          if (!dialog.open || page!==4 || !document.querySelector('#preview')) return;
                          document.querySelector('dialog .primary').click();
                          for (let i=0; i<80 && (busy || dialog.open); i++)
                            await new Promise(resolve=>setTimeout(resolve,30));
                          const saved = JSON.parse(await storage({get:'workspace'}));
                          if (saved.state.dayStart !== 480 || saved.state.dayEnd !== 1470) return;
                          document.querySelector('[data-page="2"]').click();
                          if (document.querySelectorAll('.pool-group').length !== 3) return;
                          await storage({put:{avatar:'roundtrip'}});
                          window.wsTestPassed = (await storage({get:'avatar'})) === 'roundtrip';
                        })();
                        """);
                    break;
                }
                await Task.Delay(100);
            }
            for (int i = 0; i < 50; i++)
            {
                if (await core.ExecuteScriptAsync("window.wsTestPassed === true") == "true")
                {
                    Environment.ExitCode = 0;
                    break;
                }
                await Task.Delay(100);
            }
        }
        finally { Close(); }
    }

    private void Serve(CoreWebView2Environment env, CoreWebView2WebResourceRequestedEventArgs e)
    {
        if (e.Request.Uri.StartsWith("blob:" + Origin, StringComparison.Ordinal) ||
            e.Request.Uri.StartsWith("data:image/", StringComparison.Ordinal)) return;
        // The virtual origin has no server. Never fetch missing assets from the network.
        if (e.Request.Method != "GET" || !assets.TryGetValue(e.Request.Uri, out var name))
        {
            e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "");
            return;
        }
        var type = Path.GetExtension(name) switch {
            ".html" => "text/html; charset=utf-8",
            ".css" => "text/css; charset=utf-8",
            ".js" => "text/javascript; charset=utf-8",
            ".png" => "image/png",
            ".gif" => "image/gif",
            ".svg" => "image/svg+xml",
            _ => "application/octet-stream"
        };
        var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        e.Response = env.CreateWebResourceResponse(stream, 200, "OK",
            $"Content-Type: {type}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");
    }

    private void ExportPool(CoreWebView2 core, long id, string text)
    {
        using var picker = new SaveFileDialog {
            FileName = "Ws-To-Do-Tasks.json", Filter = "JSON 文件|*.json",
            DefaultExt = "json", OverwritePrompt = true, RestoreDirectory = true
        };
        string value = "cancel";
        try
        {
            if (System.Text.Encoding.UTF8.GetByteCount(text) > 4 * 1024 * 1024)
                throw new InvalidDataException();
            if (picker.ShowDialog(this) == DialogResult.OK)
            {
                var path = picker.FileName;
                var temp = path + "." + Guid.NewGuid() + ".tmp";
                try
                {
                    File.WriteAllText(temp, text);
                    File.Move(temp, path, true);
                    value = "ok";
                }
                finally { if (File.Exists(temp)) File.Delete(temp); }
            }
        }
        catch (Exception) { value = "failed"; }
        core.PostWebMessageAsJson(JsonSerializer.Serialize(new { id, value }));
    }

    private void Reply(CoreWebView2 core, Store store, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (e.Source != Home) return;
        using var doc = JsonDocument.Parse(e.WebMessageAsJson);
        var request = doc.RootElement;
        if (!request.TryGetProperty("id", out var token) || !token.TryGetInt64(out var id)) return;
        if (request.TryGetProperty("exportPool", out var export))
        {
            // A modal file dialog cannot run inside a WebView2 event callback.
            var text = export.GetString() ?? "";
            BeginInvoke(() => ExportPool(core, id, text));
            return;
        }
        string response;
        try
        {
            response = JsonSerializer.Serialize(new { id, value = store.Handle(request) });
        }
        catch (Exception)
        {
            response = JsonSerializer.Serialize(new { id, error = "本地存储失败，请检查磁盘空间和文件权限。" });
        }
        core.PostWebMessageAsJson(response);
    }
}
