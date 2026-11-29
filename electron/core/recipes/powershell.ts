/** Échappe une chaîne pour un littéral PowerShell entre apostrophes (aucune interpolation). */
export function psQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/** Noms de commandes acceptés pour une fonction PowerShell générée. */
export const SAFE_COMMAND_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * Encode un script pour `powershell.exe -EncodedCommand` (UTF-16LE puis base64) :
 * aucun problème de guillemets ni d'accents dans la ligne de commande.
 */
export function encodePowerShell(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}
