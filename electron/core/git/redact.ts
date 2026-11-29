/**
 * Masque les secrets connus dans un texte (sorties git, messages d'erreur, journaux).
 * On masque le jeton brut ET ses formes encodées utilisées dans l'en-tête HTTP Basic.
 */
export class Redactor {
  private readonly secrets = new Set<string>();

  add(secret: string): void {
    if (!secret || secret.length < 8) return;
    this.secrets.add(secret);
    this.secrets.add(Buffer.from(`x-access-token:${secret}`).toString('base64'));
  }

  redact(text: string): string {
    let out = text;
    for (const s of this.secrets) {
      if (out.includes(s)) out = out.split(s).join('***');
    }
    // Filet de sécurité : jetons GitHub reconnaissables même s'ils n'ont pas été enregistrés.
    return out.replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, '***');
  }
}
