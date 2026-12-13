# Securite S6c (2026-12-13) : l'empreinte des trois cles qui ne se recreent
# pas, lues dans Bitwarden, pour les comparer a celles du serveur sans jamais
# les afficher. Mode d'emploi : docs/FICHE-DES-CLES.md.
#
# Tout se fait en une seule execution : copier une commande depuis une page
# web ecraserait le presse-papiers entre deux cles.
#
# L'empreinte : les 12 premiers caracteres du SHA-256 de la valeur exacte, en
# minuscules. La meme formule que sur le serveur
# (apps/api/src/commandes/empreintes-cles.ts, docker/sauvegarde/empreinte-cle.sh).
# Deux empreintes egales, c'est la meme cle.
#
# Usage, depuis n'importe ou :
#   & <racine du depot>\scripts\empreinte-cle.ps1

function Empreinte([string]$texte) {
  $h = [Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($texte))
  return ([BitConverter]::ToString($h) -replace '-', '').Substring(0, 12).ToLower()
}

$cles = @('DB_ENCRYPTION_KEY', 'MESSAGERIE_FICHIERS_KEY', 'BACKUP_ENCRYPTION_KEY')
$resultats = @()

Write-Host ""
Write-Host "Empreinte des cles rangees dans Bitwarden." -ForegroundColor Cyan
Write-Host "Aucune cle n'est affichee : seulement sa longueur et son empreinte."
Write-Host "Ne copie rien d'autre pendant que ce script tourne."

foreach ($nom in $cles) {
  Write-Host ""
  Write-Host "--- $nom ---" -ForegroundColor Cyan
  Write-Host "Dans Bitwarden, dossier OmniCare, ouvre la fiche '$nom'"
  Write-Host "et clique sur le bouton Copier du champ Mot de passe."
  $reponse = Read-Host "Puis appuie sur Entree (ou tape p puis Entree pour passer cette cle)"
  if ($reponse -eq 'p') {
    $resultats += [pscustomobject]@{ Cle = $nom; Longueur = '-'; Empreinte = 'passee' }
    continue
  }

  $valeur = [string](Get-Clipboard -Raw)
  Set-Clipboard -Value ' '
  if ($null -ne $valeur) { $valeur = $valeur -replace "(\r?\n)+$", '' }

  if ([string]::IsNullOrEmpty($valeur) -or $valeur.Trim().Length -eq 0) {
    Write-Host "Le presse-papiers est vide : cette cle n'a pas ete lue." -ForegroundColor Red
    $resultats += [pscustomobject]@{ Cle = $nom; Longueur = 0; Empreinte = 'vide' }
    continue
  }

  $e = Empreinte $valeur
  Write-Host "  longueur  : $($valeur.Length) caracteres"
  Write-Host "  empreinte : $e" -ForegroundColor Green
  if ($valeur -cne $valeur.Trim()) {
    Write-Host "  ATTENTION : un espace en trop au debut ou a la fin." -ForegroundColor Yellow
    Write-Host "  Sans l'espace, l'empreinte serait : $(Empreinte $valeur.Trim())" -ForegroundColor Yellow
    Write-Host "  Retire l'espace dans la fiche Bitwarden, puis relance ce script." -ForegroundColor Yellow
  }
  $resultats += [pscustomobject]@{ Cle = $nom; Longueur = $valeur.Length; Empreinte = $e }
  Remove-Variable valeur
}

Write-Host ""
Write-Host "Resume, a comparer avec les empreintes du serveur :" -ForegroundColor Cyan
$resultats | Format-Table -AutoSize | Out-String | Write-Host
Write-Host "Le presse-papiers a ete vide." -ForegroundColor Green
Write-Host "Vide aussi son historique : touches Windows + V, puis 'Effacer tout'." -ForegroundColor Yellow
