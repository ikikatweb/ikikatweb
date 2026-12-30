' Yol-bagimsiz gizli calistirici. Kendi klasorunden supabase-saglik.bat dosyasini penceresiz calistirir.
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
CreateObject("WScript.Shell").Run """" & dir & "\supabase-saglik.bat""", 0, False
