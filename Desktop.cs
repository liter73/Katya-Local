using System;
using System.IO;
using System.Diagnostics;
using System.Reflection;
using System.IO.Compression;
using System.Windows.Forms;
using System.Drawing;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;
[assembly: AssemblyVersion("2.12.0.0")]
[assembly: AssemblyProduct("Katya Local")]
static class Program {
 internal static string root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"KatyaLocal");
 internal static string legacy=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"IskraLocal");
 internal static string bin=Path.Combine(root,"app-"+typeof(Program).Module.ModuleVersionId.ToString("N").Substring(0,12));
 internal static bool check;
 [System.Runtime.InteropServices.DllImport("user32.dll")]static extern bool SetProcessDPIAware();
 [STAThread] static void Main(string[] args){
  check=args.Length==1&&args[0]=="--check";
  if(!check&&!File.Exists(Path.Combine(root,"settings.json"))&&Directory.Exists(legacy)){root=legacy;bin=Path.Combine(root,Path.GetFileName(bin));}
  if(check){root=Path.Combine(root,"check");bin=Path.Combine(root,Path.GetFileName(bin));}
  bool first;
  using(var mutex=new Mutex(true,"Local\\IskraLocal"+check,out first)){
   if(!first){MessageBox.Show("Катя уже запущена. Проверь панель задач.","Катя");return;}
   SetProcessDPIAware();Application.EnableVisualStyles();
   try{
    Directory.CreateDirectory(root);
    if(!File.Exists(Path.Combine(bin,"ok"))){
     var splash=new Form{Text="Катя",StartPosition=FormStartPosition.CenterScreen,ClientSize=new Size(410,110),BackColor=Color.FromArgb(33,34,32),FormBorderStyle=FormBorderStyle.None};
     splash.Controls.Add(new Label{Text="★   Готовлю Катю к запуску…",Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleCenter,ForeColor=Color.White,Font=new Font("Segoe UI",14)});
     if(!check){splash.Show();splash.Refresh();}
     string tmp=bin+"-"+Guid.NewGuid();
     Directory.CreateDirectory(tmp);
     foreach(var n in new[]{"runtime","app"})using(var z=new ZipArchive(Assembly.GetExecutingAssembly().GetManifestResourceStream(n)))z.ExtractToDirectory(tmp);
     File.WriteAllText(Path.Combine(tmp,"ok"),"2.12.0");
     Directory.Move(tmp,bin);splash.Dispose();
    }
    VerifyApp();
    AppDomain.CurrentDomain.AssemblyResolve+=(sender,e)=>{
     var n=new AssemblyName(e.Name).Name;
     return n=="Microsoft.Web.WebView2.Core"||n=="Microsoft.Web.WebView2.WinForms"?Assembly.LoadFrom(Path.Combine(bin,n+".dll")):null;
    };
    Environment.CurrentDirectory=bin;
    Run();
   }catch(Exception e){Fail(e);}
  }
 }
 [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
 static void Run(){Application.Run(new Window());}
 static void VerifyApp(){
 using(var archive=new ZipArchive(Assembly.GetExecutingAssembly().GetManifestResourceStream("app")))
 using(var sha=SHA256.Create())foreach(var entry in archive.Entries){
 using(var packed=entry.Open())using(var installed=File.OpenRead(Path.Combine(bin,entry.FullName)))
 if(!String.Equals(Convert.ToBase64String(sha.ComputeHash(packed)),Convert.ToBase64String(sha.ComputeHash(installed))))throw new InvalidDataException("Проверка файлов приложения не пройдена.");
 }
 }
 internal static void Fail(Exception e){
 if(check)File.WriteAllText(Path.Combine(root,"error.txt"),e.ToString());
 else MessageBox.Show("Не удалось открыть приложение. Проверь установку Microsoft Edge WebView2 Runtime.\n"+e.Message,"Катя");
 Environment.ExitCode=1;
 }
}
class Window:Form{
 WebView2 view=new WebView2{Dock=DockStyle.Fill};
 Process worker;
 string initialSource;
 JavaScriptSerializer json=new JavaScriptSerializer();
 string secret=Path.Combine(Program.root,"token.bin");
 static UTF8Encoding utf=new UTF8Encoding(false);
 public Window(){
 Text="КАТЯ   /   Пульт связи   •   2.12.0";Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
 StartPosition=FormStartPosition.CenterScreen; MinimumSize=new Size(820,600);Size=new Size(1090,780);
 BackColor=Color.FromArgb(33,34,32); Controls.Add(view);Shown+=Open;
 FormClosed+=(s,e)=>{if(worker!=null&&!worker.HasExited)worker.StandardInput.Close();};
 }
 async void Open(object sender,EventArgs args){
 try{
 CoreWebView2Environment.SetLoaderDllFolderPath(Program.bin);
 var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Program.root,"browser"));
 await view.EnsureCoreWebView2Async(env);
 var w=view.CoreWebView2;
 w.Settings.AreDevToolsEnabled=false;w.Settings.AreDefaultContextMenusEnabled=false;w.Settings.IsPasswordAutosaveEnabled=false;
 w.Settings.AreHostObjectsAllowed=false;w.Settings.IsGeneralAutofillEnabled=false;
 w.DownloadStarting+=(s,e)=>e.Cancel=true;
 w.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
 w.NewWindowRequested+=(s,e)=>e.Handled=true;
 w.NavigationStarting+=(s,e)=>{if(initialSource==null && (e.Uri=="about:blank"||e.Uri.StartsWith("data:text/html",StringComparison.OrdinalIgnoreCase))) initialSource=e.Uri;else e.Cancel=true;};
 w.WebMessageReceived+=Receive;
 var p=new ProcessStartInfo(Path.Combine(Program.bin,"node.exe"),"desktop.js"){
   WorkingDirectory=Program.bin,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=utf,StandardErrorEncoding=utf};
 p.EnvironmentVariables["KATYA_HOME"]=Program.root;
 p.EnvironmentVariables["PATH"]=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".lmstudio","bin")+";"+Environment.GetEnvironmentVariable("PATH");
 p.EnvironmentVariables.Remove("DISCORD_TOKEN");p.EnvironmentVariables.Remove("NODE_PATH");p.EnvironmentVariables.Remove("KATYA_DB");p.EnvironmentVariables.Remove("ISKRA_DB");p.EnvironmentVariables.Remove("KATYA_CHECK");p.EnvironmentVariables.Remove("NODE_OPTIONS");if(Program.check)p.EnvironmentVariables["KATYA_CHECK"]="1";
 worker=new Process{StartInfo=p};
 worker.OutputDataReceived+=(s,e)=>{if(e.Data!=null&&e.Data.StartsWith("{")&&!IsDisposed)BeginInvoke((Action)(()=>w.PostWebMessageAsJson(e.Data)));};
 worker.Start();worker.BeginOutputReadLine();worker.BeginErrorReadLine();
 var nonce=new byte[24];using(var rng=RandomNumberGenerator.Create())rng.GetBytes(nonce);
 string themeFile=Path.Combine(Program.root,"theme.txt");
 string theme=File.Exists(themeFile)&&File.ReadAllText(themeFile).Trim()=="cyber"?"cyber":"atomic";
 w.NavigateToString(File.ReadAllText(Path.Combine(Program.bin,"ui.html")).Replace("__KATYA_FX__",File.Exists(Path.Combine(Program.root,"motion-off"))?"still":"").Replace("__KATYA_THEME__",theme).Replace("/*KATYA_TUNING*/",File.ReadAllText(Path.Combine(Program.bin,"tuning.js"))).Replace("__KATYA_NONCE__",Convert.ToBase64String(nonce)));
 if(Program.check){
 await Task.Delay(4000);
 await w.ExecuteScriptAsync("document.getElementById('save').click()");
 await Task.Delay(3100);
 using(var f=File.Create(Path.Combine(Program.root,"screen.png")))await w.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
 foreach(string style in new[]{"atomic","cyber"}){
 await w.ExecuteScriptAsync("go(0);themeMenu.value='"+style+"';themeMenu.onchange()");
 await Task.Delay(650);
 string motion=await w.ExecuteScriptAsync("(()=>{const count=()=>document.getAnimations().filter(a=>a.effect.getTiming().iterations===Infinity).length;const first=count();$('fx').click();const second=count();$('fx').click();return {first,second,restored:count(),width:document.documentElement.scrollWidth}})()");
 File.WriteAllText(Path.Combine(Program.root,style+"-fx.json"),motion);
 await Task.Delay(600);
 using(var f=File.Create(Path.Combine(Program.root,style+".png")))await w.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
 if(File.ReadAllText(themeFile)!=style)throw new InvalidDataException("Ошибка сохранения темы");
 await w.ExecuteScriptAsync("go(1)");await Task.Delay(250);
 using(var f=File.Create(Path.Combine(Program.root,style+"-model.png")))await w.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
 }
 await w.ExecuteScriptAsync("go(0);themeMenu.value='"+theme+"';themeMenu.onchange()");
 File.WriteAllText(Path.Combine(Program.root,"test.json"),await w.ExecuteScriptAsync("document.body.innerText"));
 File.WriteAllText(Path.Combine(Program.root,"switch.json"),await w.ExecuteScriptAsync(@"(()=>{
 const model=$('model'), start=model.selectedIndex;
 if(model.options.length<2)return 'single';
 const pick=i=>{model.selectedIndex=i;model.onchange()};
 const field=$('context'), menu=$('sizes');
 const before=field.value;
 field.value='54321';field.oninput();
 pick((start+1)%model.options.length);pick(start);
 const custom=field.value==='54321' && menu.value==='custom';
 menu.value='65536';menu.onchange();
 const preset=field.value==='65536';
 field.value=before;field.oninput();
 const temp=$('temp');
 temp.value='0.31';temp.oninput();
 pick((start+1)%model.options.length);
 const different=$('autoTune').checked && Number(temp.value)!==0.31;
 pick(start);
 const restored=!$('autoTune').checked && Number(temp.value)===0.31;
 $('autoTune').checked=true;$('autoTune').onchange();go(1);
 return {custom,preset,different,restored,summary:$('tuneInfo').textContent};
 })()"));
 await Task.Delay(350);
 using(var f=File.Create(Path.Combine(Program.root,"tuning.png")))await w.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
 await w.ExecuteScriptAsync("go(2)");await Task.Delay(350);
 using(var f=File.Create(Path.Combine(Program.root,"profile.png")))await w.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
 await w.ExecuteScriptAsync("go(5)");await Task.Delay(750);
 await w.ExecuteScriptAsync(@"(()=>{
 const test=document.querySelector('#itemsMem details');
 if(!test||!test.textContent.includes('katya-smoke-23'))return;
 test.open=true;
 const edit=test.querySelector('button.link:not(.danger)');
 if(edit){edit.click();test.querySelector('textarea').value='Увлекаюсь шахматами';test.querySelector('button.primary').click()}
 })()");
 await Task.Delay(500);
 await w.ExecuteScriptAsync("const card=document.querySelector('#itemsMem details');if(card)card.open=true");
 File.WriteAllText(Path.Combine(Program.root,"archive.json"),await w.ExecuteScriptAsync("JSON.stringify([$('heading').textContent,$('countMem').textContent])"));
 using(var f=File.Create(Path.Combine(Program.root,"archive.png")))await w.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
 if(await w.ExecuteScriptAsync("Boolean(document.getElementById(\u0027countMem\u0027)?.textContent && document.getElementById(\u0027model\u0027)?.options.length)")!="true")throw new InvalidDataException("Проверка окна не пройдена.");
 Close();
 }
 }catch(Exception e){Program.Fail(e);Close();}
 }
 void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs e){
 try{
 if(initialSource==null||(e.Source!="about:blank"&&e.Source!=initialSource)||e.WebMessageAsJson.Length>524288)return;
 var d=json.Deserialize<System.Collections.Generic.Dictionary<string,object>>(e.WebMessageAsJson);
 string op=(string)d["op"];
 if(op=="motion"){
 string flag=Path.Combine(Program.root,"motion-off");
 if((bool)d["enabled"])File.Delete(flag);else File.WriteAllText(flag,"off",utf);
 return;
 }
 if(op=="theme"){
 string theme=d["id"] as string;
 if(theme=="atomic"||theme=="cyber")File.WriteAllText(Path.Combine(Program.root,"theme.txt"),theme,utf);
 return;
 }
 if(op=="link"){
 var u=new Uri((string)d["url"]);
 if(u.Scheme=="https"&&u.IsDefaultPort&&u.UserInfo.Length==0&&((u.Host=="discord.com"&&(u.AbsolutePath=="/developers/applications"||u.AbsolutePath=="/oauth2/authorize"||u.AbsolutePath=="/api/oauth2/authorize"))||((u.Host=="lmstudio.ai"||u.Host=="ollama.com")&&u.AbsolutePath=="/")||(u.Host=="github.com"&&u.AbsolutePath=="/liter73/Katya-Local")))Process.Start(new ProcessStartInfo(u.AbsoluteUri){UseShellExecute=true});
 return;
 }
 if(op=="eraseToken"){File.Delete(secret);return;}
 if(op=="init")d["saved"]=File.Exists(secret);
 if(op=="start"){
 string t=((string)d["token"]).Trim();
 if(t.Length>0)File.WriteAllBytes(secret,ProtectedData.Protect(utf.GetBytes(t),null,DataProtectionScope.CurrentUser));
 else if(File.Exists(secret))d["token"]=utf.GetString(ProtectedData.Unprotect(File.ReadAllBytes(secret),null,DataProtectionScope.CurrentUser));
 }
 byte[] bytes=utf.GetBytes(json.Serialize(d)+"\n");
 worker.StandardInput.BaseStream.Write(bytes,0,bytes.Length);worker.StandardInput.BaseStream.Flush();
 }catch(Exception ex){view.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {kind="error",text=ex.Message}));}
 }
}
