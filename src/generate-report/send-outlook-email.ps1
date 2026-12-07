param(
  [Parameter(Mandatory = $true)]
  [string]$Recipient,

  [Parameter(Mandatory = $true)]
  [string]$Subject,

  [Parameter(Mandatory = $true)]
  [string]$Body,

  [switch]$IsBodyHtml,

  [string]$AttachmentPath
)

try {
  $outlook = New-Object -ComObject Outlook.Application
  $namespace = $outlook.GetNamespace('MAPI')
  $null = $namespace.GetDefaultFolder(6)

  $mail = $outlook.CreateItem(0)
  $mail.To = $Recipient
  $mail.Subject = $Subject
  if ($IsBodyHtml) {
    $mail.HTMLBody = $Body
  } else {
    $mail.Body = $Body
  }

  if ($AttachmentPath) {
    $mail.Attachments.Add($AttachmentPath) | Out-Null
  }

  $mail.Send()
  Write-Output "Outlook email sent to $Recipient."
}
catch {
  Write-Error "Outlook email failed: $($_.Exception.Message)"
  exit 1
}
