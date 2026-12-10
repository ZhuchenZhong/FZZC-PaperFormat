using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Launcher
{
    internal const string Title = "至诚论文格式助手";
    private const string PayloadPrefix = "FZZC-PaperFormat.Payload.";
    private const uint DllLoadDirectoryAndSystemPaths = 0x100 | 0x1000;

    [STAThread]
    private static int Main(string[] args)
    {
        AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling", false);
        AppContext.SetSwitch("Switch.System.IO.BlockLongPaths", false);
        if (args.Length > 0)
        {
            try { return RunCli(args); }
            catch (Exception error)
            {
                byte[] message = Encoding.UTF8.GetBytes("{\"schema_version\":1,\"error\":{\"code\":\"launcher_failed\",\"message\":" + JsonString(error.Message) + "}}\n");
                using (Stream output = Console.OpenStandardOutput()) output.Write(message, 0, message.Length);
                return 3;
            }
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try
        {
            string localData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string appData = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ".zcformat");
            string defaultData = Path.Combine(appData, "data");
            string legacyData = Path.Combine(localData, "FZZC-PaperFormat", "data");
            if (!Directory.Exists(legacyData))
                legacyData = Path.Combine(localData, "AIBase", "data");
            try
            {
                Directory.CreateDirectory(Path.Combine(appData, "cache"));
                Directory.CreateDirectory(Path.Combine(appData, "logs"));
                File.SetAttributes(appData, File.GetAttributes(appData) | FileAttributes.Hidden);
            }
            catch (UnauthorizedAccessException)
            {
                throw new InvalidOperationException("程序所在文件夹不可写，请将程序移到你有写权限的文件夹后再打开。");
            }
            string data = Environment.GetEnvironmentVariable("FZZC_PAPERFORMAT_DATA_DIR")
                ?? Environment.GetEnvironmentVariable("AIBASE_DATA_DIR");
            data = Path.GetFullPath(String.IsNullOrWhiteSpace(data) ? defaultData : data);
            if (data.Length > Path.GetPathRoot(data).Length)
                data = data.TrimEnd(Path.DirectorySeparatorChar);
            string key;
            using (var hash = SHA256.Create())
                key = BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(data.ToUpperInvariant())));

            bool first;
            // Share the lock with older launchers when using the same data directory.
            using (var instance = new Mutex(true, @"Local\AIBase-" + key, out first))
            {
                if (!first)
                {
                    MessageBox.Show("这个数据目录已有桌面版窗口正在使用。", Title);
                    return 0;
                }
                try
                {
                    Run(Path.Combine(appData, "webview", key.Substring(0, 23)), data, Unpack(appData), appData,
                        data == defaultData && !Directory.Exists(data) ? legacyData : null);
                }
                finally
                {
                    instance.ReleaseMutex();
                }
            }
        }
        catch (Exception error)
        {
            ShowError(error);
        }
        return 0;
    }

    private static int RunCli(string[] args)
    {
        IntPtr outputHandle = GetStdHandle(-11);
        if (outputHandle == IntPtr.Zero || outputHandle == new IntPtr(-1)) AttachConsole(0xffffffff);
        string storage = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ".zcformat");
        Directory.CreateDirectory(Path.Combine(storage, "cache"));
        string runtime = ExtendedPath(Unpack(storage));
        string[] forwarded = args[0] == "--cli" ? args.Skip(1).ToArray() : args;
        var start = new ProcessStartInfo
        {
            FileName = Path.Combine(runtime, "python", "python.exe"),
            Arguments = "-I -B " + QuoteArg(Path.Combine(runtime, "backend.py")) + " --cli " + String.Join(" ", forwarded.Select(QuoteArg)),
            WorkingDirectory = Environment.CurrentDirectory,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        start.EnvironmentVariables["FZZC_PAPERFORMAT_ROOT"] = runtime;
        start.EnvironmentVariables["FZZC_PAPERFORMAT_STORAGE_DIR"] = storage;
        start.EnvironmentVariables["FZZC_PAPERFORMAT_DATA_DIR"] = Environment.GetEnvironmentVariable("FZZC_PAPERFORMAT_DATA_DIR") ?? Path.Combine(storage, "data");
        foreach (string key in new[] { "TMP", "TEMP", "TMPDIR" }) start.EnvironmentVariables[key] = Path.Combine(storage, "cache");
        using (var process = new Process { StartInfo = start })
        using (var job = new ProcessJob())
        {
            process.Start();
            job.Add(process);
            Task stdout = process.StandardOutput.BaseStream.CopyToAsync(Console.OpenStandardOutput());
            Task stderr = process.StandardError.BaseStream.CopyToAsync(Console.OpenStandardError());
            process.WaitForExit();
            Task.WaitAll(stdout, stderr);
            return process.ExitCode;
        }
    }

    private static string QuoteArg(string value)
    {
        var result = new StringBuilder("\"");
        int slashes = 0;
        foreach (char c in value)
        {
            if (c == '\\') { slashes++; continue; }
            result.Append('\\', c == '"' ? slashes * 2 + 1 : slashes);
            result.Append(c);
            slashes = 0;
        }
        result.Append('\\', slashes * 2);
        return result.Append('"').ToString();
    }

    private static string JsonString(string value)
    {
        var result = new StringBuilder("\"");
        foreach (char c in value)
        {
            if (c == '\\' || c == '"') result.Append('\\').Append(c);
            else if (c < 32) result.Append("\\u").Append(((int)c).ToString("x4"));
            else result.Append(c);
        }
        return result.Append('"').ToString();
    }

    [DllImport("kernel32.dll")] private static extern bool AttachConsole(uint processId);
    [DllImport("kernel32.dll")] private static extern IntPtr GetStdHandle(int handle);

    internal static void ShowError(Exception error)
    {
        MessageBox.Show(error.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
    }

    internal static string ExtendedPath(string path)
    {
        if (path.StartsWith(@"\\?\"))
            return path;
        return path.StartsWith(@"\\") ? @"\\?\UNC\" + path.Substring(2) : @"\\?\" + path;
    }

    private static string Unpack(string appData)
    {
        var assembly = Assembly.GetExecutingAssembly();
        string resource = assembly.GetManifestResourceNames().Single(name => name.StartsWith(PayloadPrefix));
        string target = Path.Combine(appData, "runtime", resource.Substring(PayloadPrefix.Length));
        string extendedTarget = ExtendedPath(target);
        if (Directory.Exists(extendedTarget))
            return target;

        string stagingRoot = target + "-" + Guid.NewGuid().ToString("N");
        string staging = ExtendedPath(stagingRoot);
        Directory.CreateDirectory(staging);
        try
        {
            using (var stream = assembly.GetManifestResourceStream(resource))
            using (var zip = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                string prefix = Path.GetFullPath(stagingRoot) + Path.DirectorySeparatorChar;
                foreach (var entry in zip.Entries)
                {
                    // Extended Windows paths require backslashes in ZIP member names.
                    string member = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                    string destination = Path.GetFullPath(Path.Combine(stagingRoot, member));
                    if (!destination.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("运行环境文件路径无效。");
                    if (String.IsNullOrEmpty(entry.Name))
                        Directory.CreateDirectory(ExtendedPath(destination));
                    else
                    {
                        Directory.CreateDirectory(ExtendedPath(Path.GetDirectoryName(destination)));
                        entry.ExtractToFile(ExtendedPath(destination), false);
                    }
                }
            }

            try { Directory.Move(staging, extendedTarget); }
            catch (IOException)
            {
                if (!Directory.Exists(extendedTarget))
                    throw;
            }
            return target;
        }
        finally
        {
            if (Directory.Exists(staging))
                Directory.Delete(staging, true);
        }
    }

    private static void Run(string profile, string data, string runtime, string storage, string legacy)
    {
        if (LoadLibraryEx(Path.Combine(runtime, "webview", "WebView2Loader.dll"),
            IntPtr.Zero, DllLoadDirectoryAndSystemPaths) == IntPtr.Zero)
            throw new InvalidOperationException("无法加载 WebView2 组件。");
        AppDomain.CurrentDomain.AssemblyResolve += (sender, args) =>
        {
            string name = new AssemblyName(args.Name).Name;
            if (name == "Microsoft.Web.WebView2.Core" || name == "Microsoft.Web.WebView2.WinForms")
                return Assembly.LoadFrom(Path.Combine(runtime, "webview", name + ".dll"));
            return null;
        };
        using (var window = new DesktopWindow(profile, data, runtime, storage, legacy))
            Application.Run(window);
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr LoadLibraryEx(string path, IntPtr file, uint flags);
}

internal sealed class DesktopWindow : Form
{
    private readonly string profile;
    private readonly string data;
    private readonly string runtime;
    private readonly string storage;
    private readonly string legacy;
    private Backend backend;

    internal DesktopWindow(string profile, string data, string runtime, string storage, string legacy)
    {
        this.profile = profile;
        this.data = data;
        this.runtime = runtime;
        this.storage = storage;
        this.legacy = legacy;
        Text = Launcher.Title;
        StartPosition = FormStartPosition.CenterScreen;
        MinimumSize = new Size(620, 460);
        var area = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min(1280, area.Width), Math.Min(880, area.Height));
        BackColor = Color.White;
    }

    protected override async void OnShown(EventArgs args)
    {
        base.OnShown(args);
        try
        {
            CoreWebView2Environment environment;
            try
            {
                environment = await CoreWebView2Environment.CreateAsync(null, profile);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                throw new InvalidOperationException("缺少 Microsoft Edge WebView2 Runtime，请安装后重新打开。");
            }
            if (IsDisposed || Disposing)
                return;

            var web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.White };
            Controls.Add(web);
            await web.EnsureCoreWebView2Async(environment);
            if (IsDisposed || Disposing)
                return;

            backend = new Backend(runtime, data, storage, legacy);
            Uri home = await backend.ReadyAsync();
            if (IsDisposed || Disposing)
                return;

            web.CoreWebView2.NavigationStarting += (sender, navigation) =>
            {
                if (IsLocal(home, navigation.Uri))
                    return;
                navigation.Cancel = true;
                if (navigation.IsUserInitiated)
                    OpenExternal(navigation.Uri);
            };
            web.CoreWebView2.NewWindowRequested += (sender, popup) =>
            {
                popup.Handled = true;
                if (IsLocal(home, popup.Uri))
                    web.CoreWebView2.Navigate(popup.Uri);
                else if (popup.IsUserInitiated)
                    OpenExternal(popup.Uri);
            };
            web.Source = home;
        }
        catch (Exception error)
        {
            if (!IsDisposed && !Disposing)
            {
                Launcher.ShowError(error);
                Close();
            }
        }
    }

    private static bool IsLocal(Uri home, string url)
    {
        Uri target;
        return Uri.TryCreate(url, UriKind.Absolute, out target)
            && target.GetLeftPart(UriPartial.Authority) == home.GetLeftPart(UriPartial.Authority);
    }

    private static void OpenExternal(string url)
    {
        Uri target;
        if (!Uri.TryCreate(url, UriKind.Absolute, out target)
            || (target.Scheme != Uri.UriSchemeHttps && target.Scheme != Uri.UriSchemeHttp))
            return;
        try { Process.Start(new ProcessStartInfo(target.AbsoluteUri) { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception error) { Launcher.ShowError(error); }
    }

    protected override void OnFormClosed(FormClosedEventArgs args)
    {
        if (backend != null)
            backend.Dispose();
        base.OnFormClosed(args);
    }
}

internal sealed class Backend : IDisposable
{
    private readonly TaskCompletionSource<int> port = new TaskCompletionSource<int>(
        TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly Process process;
    private readonly ProcessJob job = new ProcessJob();

    internal Backend(string runtime, string data, string storage, string legacy)
    {
        runtime = Launcher.ExtendedPath(runtime);
        var start = new ProcessStartInfo
        {
            FileName = Path.Combine(runtime, "python", "python.exe"),
            Arguments = "-I -B \"" + Path.Combine(runtime, "backend.py") + "\"",
            WorkingDirectory = runtime,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
        };
        start.EnvironmentVariables["FZZC_PAPERFORMAT_ROOT"] = runtime;
        start.EnvironmentVariables["FZZC_PAPERFORMAT_DATA_DIR"] = data;
        start.EnvironmentVariables["FZZC_PAPERFORMAT_STORAGE_DIR"] = storage;
        if (legacy != null)
            start.EnvironmentVariables["FZZC_PAPERFORMAT_LEGACY_DATA_DIR"] = legacy;
        foreach (string name in new[] { "TMP", "TEMP", "TMPDIR" })
            start.EnvironmentVariables[name] = Path.Combine(storage, "cache");
        start.EnvironmentVariables["FZZC_PAPERFORMAT_API_PORT"] = "0";
        start.EnvironmentVariables["FZZC_PAPERFORMAT_CORS_ORIGINS"] = "";
        process = new Process { StartInfo = start, EnableRaisingEvents = true };
        process.OutputDataReceived += (sender, message) =>
        {
            int number;
            if (Int32.TryParse(message.Data, out number) && number > 0 && number <= 65535)
                port.TrySetResult(number);
        };
        process.Exited += (sender, args) => port.TrySetResult(0);
        try
        {
            process.Start();
            job.Add(process);
            process.BeginOutputReadLine();
            process.StandardInput.WriteLine("start");
        }
        catch
        {
            job.Dispose();
            try { process.StandardInput.Close(); }
            catch (InvalidOperationException) { }
            catch (IOException) { }
            process.Dispose();
            throw;
        }
    }

    internal async Task<Uri> ReadyAsync()
    {
        if (await Task.WhenAny(port.Task, Task.Delay(12000)) != port.Task)
            throw new TimeoutException("等待本地服务启动超时。");
        int number = await port.Task;
        if (number == 0)
            throw new InvalidOperationException("本地服务启动失败，请检查 .zcformat/logs 中的日志。");
        var home = new Uri("http://127.0.0.1:" + number + "/");
        for (int attempt = 0; attempt < 60 && !process.HasExited; attempt++)
        {
            var request = WebRequest.CreateHttp(new Uri(home, "api/health"));
            request.Proxy = null;
            try
            {
                var response = request.GetResponseAsync();
                if (await Task.WhenAny(response, Task.Delay(500)) == response)
                {
                    using (var health = (HttpWebResponse)await response)
                        if (health.StatusCode == HttpStatusCode.OK)
                            return home;
                }
            }
            catch (WebException) { }
            finally { request.Abort(); }
            await Task.Delay(200);
        }
        throw new InvalidOperationException("本地服务未能启动，请检查数据目录是否可写。");
    }

    public void Dispose()
    {
        try
        {
            if (!process.HasExited)
            {
                try { process.StandardInput.Close(); }
                catch (IOException) { }
                process.WaitForExit(3000);
            }
        }
        finally
        {
            job.Dispose();
            process.Dispose();
        }
    }
}
