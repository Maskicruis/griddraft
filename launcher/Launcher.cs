using System;
using System.IO;
using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Security.Cryptography;
using System.Windows.Forms;

class Launcher {
    static string Quote(string value) {
        var result = new StringBuilder("\""); int slashes = 0;
        foreach (char c in value) {
            if (c == '\\') { slashes++; continue; }
            if (c == '"') result.Append('\\', slashes * 2 + 1);
            else result.Append('\\', slashes);
            result.Append(c); slashes = 0;
        }
        result.Append('\\', slashes * 2); return result.Append('"').ToString();
    }
    [STAThread] static int Main(string[] args) {
        try {
            string root = AppDomain.CurrentDomain.BaseDirectory;
            string file = Path.Combine(root, "配置", "启动.json");
            var data = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(file, Encoding.UTF8));
            string relative = Convert.ToString(data["program"]), expected = Convert.ToString(data["sha256"]);
            if (!Regex.IsMatch(relative, @"^程序/GridDraft-Desktop-\d+\.\d+\.\d+-x64\.exe$") || !Regex.IsMatch(expected, "^[a-f0-9]{64}$")) throw new Exception("项目启动配置无效。");
            string program = Path.GetFullPath(Path.Combine(root, relative.Replace('/', Path.DirectorySeparatorChar)));
            if (!program.StartsWith(Path.GetFullPath(root), StringComparison.OrdinalIgnoreCase)) throw new Exception("启动路径超出项目文件夹。");
            using (var stream = File.OpenRead(program)) using (var sha = SHA256.Create()) {
                string actual = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
                if (actual != expected) throw new Exception("程序完整性校验失败，请重新安装完整项目包。");
            }
            var arguments = new StringBuilder(Quote("--project-root=" + root.TrimEnd(Path.DirectorySeparatorChar)));
            bool testing = false;
            foreach (string arg in args) {
                if (arg.StartsWith("--project-root=")) continue;
                arguments.Append(' ').Append(Quote(arg));
                if (arg == "--isolated-test") testing = true;
            }
            var info = new ProcessStartInfo(program, arguments.ToString());
            info.WorkingDirectory = root; info.UseShellExecute = false;
            using (var process = Process.Start(info)) {
                if (testing) { process.WaitForExit(); return process.ExitCode; }
            }
            return 0;
        } catch (Exception error) {
            MessageBox.Show(error.Message + "\n\n请保留工期、项目和导出文件，再重新部署完整项目包。", "GridDraft 启动失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
