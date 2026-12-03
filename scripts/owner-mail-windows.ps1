param(
    [switch]$SendPending,
    [ValidateRange(1,2147483647)][int]$Count = 1,
    [string]$Python
)
$ErrorActionPreference = 'Stop'
$configDir = Join-Path ([Environment]::GetFolderPath('UserProfile')) '.warsha-local'
$configFile = Join-Path $configDir 'owner-mail.xml'
$senderScript = Join-Path $PSScriptRoot 'notify-owner.py'

function Send-OwnerMail($settings, [string]$Kind, [int]$Number) {
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $settings.Python
    $start.Arguments = '"{0}" {1} {2}' -f $senderScript,$Kind,$Number
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.EnvironmentVariables['WARSHA_OWNER_SMTP_HOST'] = 'smtp.gmail.com'
    $start.EnvironmentVariables['WARSHA_OWNER_SMTP_PORT'] = '465'
    $start.EnvironmentVariables['WARSHA_OWNER_SMTP_USER'] = $settings.Account.UserName
    $start.EnvironmentVariables['WARSHA_OWNER_SMTP_PASSWORD'] = $settings.Account.GetNetworkCredential().Password
    $process = [Diagnostics.Process]::Start($start)
    try {
        $start.EnvironmentVariables.Remove('WARSHA_OWNER_SMTP_PASSWORD')
        if (!$process.WaitForExit(18000)) {
            $process.Kill()
            throw 'Mail delivery timed out'
        }
        if ($process.ExitCode -ne 0) { throw 'Mail delivery was not confirmed' }
    } finally { $process.Dispose() }
}

if ($SendPending) {
    Send-OwnerMail (Import-Clixml -LiteralPath $configFile) 'alert' $Count
    exit
}

if (!$Python) { $Python = (Get-Command python -CommandType Application -ErrorAction Stop).Source }
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$form = [Windows.Forms.Form]::new()
$form.Text = 'مكتبي | إعداد بريد المالك'
$form.ClientSize = [Drawing.Size]::new(550,385)
$form.Font = [Drawing.Font]::new('Segoe UI',11)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.RightToLeft = 'Yes'
function Add-Row([string]$Type,[string]$Text,[int]$Top,[int]$Height) {
    $control = New-Object ("System.Windows.Forms." + $Type)
    $control.Text = $Text
    $control.SetBounds(24,$Top,502,$Height)
    $form.Controls.Add($control)
    return $control
}
$recipient = Add-Row Label 'بريد المالك المستلم: adnan.faroukh000@gmail.com' 14 31
$senderLabel = Add-Row Label 'حساب Gmail الذي سيرسل تنبيهات مكتبي' 55 29
$sender = Add-Row TextBox 'adnan.faroukh000@gmail.com' 84 34
$sender.RightToLeft = 'No'
$passwordLabel = Add-Row Label 'كلمة مرور التطبيقات الخاصة بحساب المُرسل' 128 29
$password = Add-Row TextBox '' 157 34
$password.UseSystemPasswordChar = $true
$password.RightToLeft = 'No'
$help = Add-Row LinkLabel 'فتح صفحة كلمات مرور التطبيقات في حساب Google' 205 29
$help.Add_LinkClicked({ Start-Process 'https://myaccount.google.com/apppasswords' })
$submit = Add-Row Button 'إرسال تنبيه تجريبي وتفعيل البريد' 245 42
$status = Add-Row Label 'بعد قبول Gmail للرسالة، يحفظ Windows إعداد الإرسال مشفّرًا لحسابك على هذا الجهاز.' 306 69
$form.AcceptButton = $submit
$form.Add_Shown({ $form.Activate(); $password.Focus() })
$submit.Add_Click({
    $address = $sender.Text.Trim()
    $secret = $password.Text.Replace(' ','')
    if ($address -notmatch '^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$' -or $secret -notmatch '^[A-Za-z0-9]{16}$') {
        $status.Text = 'راجع بريد المُرسل وأدخل كلمة مرور التطبيقات المكوّنة من ١٦ حرفًا.'
        return
    }
    $submit.Enabled = $false
    $status.Text = 'جارٍ إرسال رسالة اختبار واحدة عبر Gmail…'
    $form.Refresh()
    $staging = Join-Path $configDir ('owner-mail-' + [guid]::NewGuid().ToString('N') + '.tmp')
    $accepted = $false
    try {
        [void][IO.Directory]::CreateDirectory($configDir)
        $credential = [PSCredential]::new($address,(ConvertTo-SecureString $secret -AsPlainText -Force))
        $secret = $null
        $settings = [pscustomobject]@{Account=$credential; Python=$Python}
        $settings | Export-Clixml -LiteralPath $staging
        Send-OwnerMail (Import-Clixml -LiteralPath $staging) 'test' 1
        $accepted = $true
        if ([IO.File]::Exists($configFile)) { [IO.File]::Replace($staging,$configFile,$null) }
        else { [IO.File]::Move($staging,$configFile) }
        $password.Clear()
        $password.Enabled = $false
        $sender.Enabled = $false
        $status.Text = 'قبل Gmail رسالة «اختبار تنبيهات مكتبي» وتفعّل إرسال التنبيهات. راجع صندوق بريد المالك ومجلد الرسائل غير المرغوب فيها.'
    } catch {
        if ($accepted) { $status.Text = 'قبل Gmail رسالة الاختبار، لكن تعذّر حفظ الإعداد محليًا.' }
        else {
            $status.Text = 'لم يتأكد إرسال الرسالة. راجع الإنترنت وبريد المُرسل وكلمة مرور التطبيقات ثم أعد المحاولة.'
            $submit.Enabled = $true
        }
    } finally {
        if ([IO.File]::Exists($staging)) { [IO.File]::Delete($staging) }
    }
})
[void]$form.ShowDialog()
