// src/services/email.service.ts
//
// Le contenu des courriels de la plateforme, et rien d'autre. L'expedition
// est dans `courriel.service.ts`, qui choisit le transport selon ce qui est
// configure : ce fichier ne sait plus par ou le message part, et n'a plus a
// changer quand l'expediteur change.
import { env } from '../config/env';

import { envoyerCourriel } from './courriel.service';
import { getIdentitePlateforme } from './parametres.service';
import type { Langue } from './message-sortant.service';

/** Le lien de connexion depend du deploiement, jamais code en dur. */
// Ces courriels vont tous a des professionnels (responsable de structure,
// agent, livreur) : leur lien mene a l'espace professionnel (V2), ou au site
// unique tant que PRO_URL n'est pas posee.
const lienConnexion = () => `${(env.PRO_URL || env.FRONTEND_URL).replace(/\/+$/, '')}/auth/login`;

export async function envoyerOtpConnexion(dto: {
    destinataire: string;
    prenomNom: string;
    code: string;
    expireDansMinutes: number;
    /** P9 : la langue du compte. */
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const en = dto.langue === 'en';
    const t = en
        ? {
            sousTitre: 'Sign-in verification',
            bonjour: `Hello ${echapperHtml(dto.prenomNom)},`,
            intro: `Use the code below to complete your sign-in to ${nom}.`,
            expire: `This code expires in ${dto.expireDansMinutes} minutes. If you did not try to sign in, ignore this email.`,
            sujet: `${nom} verification code: ${dto.code}`,
        }
        : {
            sousTitre: 'Verification de connexion',
            bonjour: `Bonjour ${echapperHtml(dto.prenomNom)},`,
            intro: `Utilisez le code ci-dessous pour finaliser votre connexion a ${nom}.`,
            expire: `Ce code expire dans ${dto.expireDansMinutes} minutes. Si vous n'avez pas demande cette connexion, ignorez cet email.`,
            sujet: `Code de verification ${nom}: ${dto.code}`,
        };

    const html = `
<!DOCTYPE html>
<html lang="${en ? 'en' : 'fr'}">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f4f6f8;font-family:Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;padding:32px 16px;">
    <tr>
      <td align="center">
        <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="background:#1B5E35;color:#ffffff;padding:24px;text-align:center;">
              <h1 style="margin:0;font-size:22px;">${nom}</h1>
              <p style="margin:6px 0 0;font-size:13px;color:#d1fae5;">${t.sousTitre}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="font-size:15px;color:#334155;margin:0 0 16px;">${t.bonjour}</p>
              <p style="font-size:15px;color:#334155;line-height:1.6;margin:0 0 20px;">
                ${t.intro}
              </p>
              <div style="text-align:center;margin:24px 0;">
                <span style="display:inline-block;background:#f0fdf4;border:1px solid #86efac;color:#14532d;font-size:34px;font-weight:800;letter-spacing:8px;padding:16px 24px;border-radius:8px;font-family:Consolas,monospace;">
                  ${dto.code}
                </span>
              </div>
              <p style="font-size:14px;color:#64748b;line-height:1.6;margin:0;">
                ${t.expire}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: t.sujet,
        html,
        sensible: true,
    });
}

// ── Email de réinitialisation de mot de passe ────────────────────
/**
 * Mot de passe oublie : le code a 6 chiffres, sans lien (2026-11-23).
 *
 * Pas de lien : la personne lit le courriel sur son telephone et tape le code
 * sur l'ordinateur, et les messageries qui ouvrent les liens d'elles-memes
 * (antivirus, apercus) ne peuvent rien en faire. Le code n'est pas dans
 * l'objet, contrairement a celui de la connexion : l'objet s'affiche sur
 * l'ecran verrouille, et ce code-ci change le mot de passe.
 */
export async function envoyerEmailResetMotDePasse(dto: {
    destinataire: string;
    prenomNom: string;
    code: string;
    expireDansMinutes: number;
    /** P9 : la langue du compte. */
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const en = dto.langue === 'en';
    const t = en
        ? {
            sousTitre: 'Password reset',
            bonjour: `Hello ${echapperHtml(dto.prenomNom)},`,
            intro: `You asked to reset your ${nom} password. Enter this code on the page where you made the request:`,
            expire: `This code expires in <strong>${dto.expireDansMinutes} minutes</strong> and can be tried 5 times.
                If you did not ask for this reset, ignore this email — your password will stay the same.`,
            prudence: `${nom} will never ask you for this code by phone or message.`,
            sujet: `Reset your ${nom} password`,
        }
        : {
            sousTitre: 'Réinitialisation de mot de passe',
            bonjour: `Bonjour ${echapperHtml(dto.prenomNom)},`,
            intro: `Vous avez demandé la réinitialisation de votre mot de passe ${nom}. Saisissez ce code sur la page où vous avez fait la demande :`,
            expire: `Ce code expire dans <strong>${dto.expireDansMinutes} minutes</strong> et peut être essayé 5 fois.
                Si vous n'avez pas demandé cette réinitialisation, ignorez cet email — votre mot de passe restera inchangé.`,
            prudence: `${nom} ne vous demandera jamais ce code par téléphone ou par message.`,
            sujet: `Reinitialisation de votre mot de passe ${nom}`,
        };

    const html = `
<!DOCTYPE html>
<html lang="${en ? 'en' : 'fr'}">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f4f6f8;font-family:Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;padding:32px 16px;">
    <tr>
      <td align="center">
        <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="background:linear-gradient(135deg,#0B2618 0%,#1B5E35 100%);color:#ffffff;padding:28px;text-align:center;">
              <h1 style="margin:0;font-size:22px;">${nom}</h1>
              <p style="margin:6px 0 0;font-size:13px;color:#d1fae5;">${t.sousTitre}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="font-size:15px;color:#334155;margin:0 0 16px;">${t.bonjour}</p>
              <p style="font-size:15px;color:#334155;line-height:1.6;margin:0 0 20px;">
                ${t.intro}
              </p>
              <div style="text-align:center;margin:24px 0;">
                <span style="display:inline-block;background:#f0fdf4;border:1px solid #86efac;color:#14532d;font-size:34px;font-weight:800;letter-spacing:8px;padding:16px 24px;border-radius:8px;font-family:Consolas,monospace;">
                  ${dto.code}
                </span>
              </div>
              <p style="font-size:13px;color:#64748b;line-height:1.6;margin:0 0 12px;">
                ${t.expire}
              </p>
              <p style="font-size:12px;color:#94a3b8;line-height:1.6;margin:0;">
                ${t.prudence}
              </p>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;padding:16px 32px;text-align:center;border-top:1px solid #e2e8f0;">
              <p style="margin:0;color:#94a3b8;font-size:12px;">${identite.copyright}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: t.sujet,
        html,
        sensible: true,
    });
}

// ── Email de bienvenue pour un admin de structure ─────────────────
export async function envoyerEmailAdminStructure(dto: {
    destinataire: string;
    prenomNom: string;
    nomStructure: string;
    telephone: string;
    motDePasseTemporaire: string;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const html = `
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Vos identifiants ${nom}</title>
</head>
<body style="margin:0;padding:0;background:#f4f6f8;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;padding:40px 20px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.08);">

          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#0B2618 0%,#1B5E35 100%);padding:40px 40px 30px;text-align:center;">
              <h1 style="color:#ffffff;margin:0;font-size:24px;font-weight:800;letter-spacing:-0.5px;">${nom}</h1>
              <p style="color:rgba(255,255,255,0.7);margin:6px 0 0;font-size:13px;">${identite.slogan}</p>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:40px;">
              <h2 style="color:#1B5E35;font-size:20px;margin:0 0 16px;font-weight:700;">Bienvenue, ${echapperHtml(dto.prenomNom)} !</h2>
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 20px;">
                Votre compte <strong>Administrateur de structure</strong> a été créé sur la plateforme ${nom}.
                Vous êtes désormais responsable de la structure suivante :
              </p>

              <!-- Structure -->
              <div style="background:#f0fdf4;border:1px solid #86efac;border-radius:8px;padding:16px 20px;margin:0 0 24px;">
                <p style="margin:0;color:#15803d;font-size:14px;font-weight:600;">🏥 ${echapperHtml(dto.nomStructure)}</p>
              </div>

              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 24px;">
                Voici vos identifiants de connexion. <strong>Conservez-les précieusement.</strong>
              </p>

              <!-- Identifiants -->
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;margin:0 0 24px;">
                <tr>
                  <td style="padding:14px 20px;border-bottom:1px solid #e2e8f0;">
                    <span style="color:#64748b;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Téléphone</span><br>
                    <strong style="color:#1e293b;font-size:16px;">${echapperHtml(dto.telephone)}</strong>
                  </td>
                </tr>
                <tr>
                  <td style="padding:14px 20px;">
                    <span style="color:#64748b;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Mot de passe temporaire</span><br>
                    <strong style="color:#1B5E35;font-size:20px;font-family:monospace;letter-spacing:2px;">${dto.motDePasseTemporaire}</strong>
                  </td>
                </tr>
              </table>

              <!-- Alerte -->
              <div style="background:#fffbeb;border:1px solid #fcd34d;border-left:4px solid #f59e0b;border-radius:8px;padding:14px 18px;margin:0 0 24px;">
                <p style="margin:0;color:#92400e;font-size:13px;line-height:1.6;">
                  ⚠️ <strong>Important :</strong> Lors de votre première connexion, vous serez invité à changer ce mot de passe temporaire.
                </p>
              </div>

              <!-- CTA -->
              <div style="text-align:center;margin:0 0 32px;">
                <a href="${lienConnexion()}"
                   style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  Se connecter à ${nom}
                </a>
              </div>

              <p style="color:#94a3b8;font-size:13px;line-height:1.6;margin:0;">
                Si vous n'êtes pas à l'origine de cette demande ou si vous rencontrez des difficultés,
                contactez l'administrateur de la plateforme.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f8fafc;padding:20px 40px;text-align:center;border-top:1px solid #e2e8f0;">
              <p style="margin:0;color:#94a3b8;font-size:12px;">
                ${identite.copyright}
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: `Vos identifiants ${nom} - ${dto.nomStructure}`,
        html,
        sensible: true,
    });
}

// ── Courriels d'une demande d'agrément ───────────────────────────
/**
 * L'ossature commune aux courriels d'agrement : en-tete, corps, pied.
 *
 * Elle existe parce que les deux courriels qui suivent ne different que par
 * trois phrases. Les ecrire deux fois en entier aurait garanti qu'ils
 * divergent au premier changement de couleur.
 */
function gabaritAgrement(dto: {
    nom: string;
    slogan: string;
    titre: string;
    salutation: string;
    corps: string;
    /** P9 : la langue du destinataire, francais par defaut. */
    langue?: Langue;
}): string {
    const en = dto.langue === 'en';
    return `
<!DOCTYPE html>
<html lang="${en ? 'en' : 'fr'}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${dto.titre}</title>
</head>
<body style="margin:0;padding:0;background:#f4f6f8;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;padding:40px 20px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.08);">

          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#0B2618 0%,#1B5E35 100%);padding:40px 40px 30px;text-align:center;">
              <h1 style="color:#ffffff;margin:0;font-size:24px;font-weight:800;letter-spacing:-0.5px;">${dto.nom}</h1>
              <p style="color:rgba(255,255,255,0.7);margin:6px 0 0;font-size:13px;">${dto.slogan}</p>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:40px;">
              <h2 style="color:#1B5E35;font-size:20px;margin:0 0 16px;font-weight:700;">${dto.salutation}</h2>
              ${dto.corps}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:20px 40px;text-align:center;">
              <p style="margin:0;color:#94a3b8;font-size:12px;line-height:1.6;">
                ${en
                    ? `This message was sent to you automatically by ${dto.nom}.<br>
                You can reply to it: your reply will reach us.`
                    : `Ce message vous est adressé automatiquement par ${dto.nom}.<br>
                Vous pouvez y répondre : votre réponse nous parviendra.`}
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;
}

/**
 * L'accusé de réception d'une demande d'agrément.
 *
 * **Le numéro de dossier est la seule chose utile de ce courriel.** Le
 * candidat n'a aucun compte sur la plateforme et ne peut donc rien y suivre :
 * ce numéro est tout ce qu'il possède pour se faire reconnaître quand il
 * rappellera. Un accusé qui ne le porterait pas ne servirait à rien.
 *
 * Aucune promesse de délai : l'examen dépend de l'administration, pas de nous.
 */
export async function envoyerAccuseDemandeAgrement(dto: {
    destinataire: string;
    prenomNom: string;
    nomStructure: string;
    numero: string;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    // Le nom et l'etablissement viennent d'un formulaire public : un `<a>`
    // dans le prenom deviendrait un lien dans un courriel signe de nous.
    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: `Demande reçue - ${dto.numero}`,
        salutation: `Votre demande est bien arrivée, ${echapperHtml(dto.prenomNom)}`,
        corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 20px;">
                Nous avons reçu la demande de rattachement de <strong>${echapperHtml(dto.nomStructure)}</strong>
                à la plateforme ${nom}, accompagnée de ses pièces justificatives.
              </p>

              <div style="background:#f0fdf4;border:1px solid #86efac;border-radius:8px;padding:16px 20px;margin:0 0 24px;text-align:center;">
                <span style="color:#15803d;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Numéro de dossier</span><br>
                <strong style="color:#15803d;font-size:22px;font-family:monospace;letter-spacing:2px;">${dto.numero}</strong>
              </div>

              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 20px;">
                Conservez ce numéro : c'est la référence de votre dossier, à rappeler
                dans tout échange à son sujet.
              </p>
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0;">
                Votre dossier va être examiné. Vous recevrez notre décision à cette
                même adresse. Si votre demande est acceptée, ce courriel sera suivi de
                vos identifiants de connexion.
              </p>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: `Demande reçue - dossier ${dto.numero}`,
        html,
        obligatoire: true,
    });
}

/**
 * Le refus d'une demande, avec son motif.
 *
 * **Le motif n'est pas une politesse : sans lui, le candidat redépose un
 * dossier identique**, et personne n'y gagne. Il est obligatoire côté API
 * pour cette raison.
 */
export async function envoyerRefusDemandeAgrement(dto: {
    destinataire: string;
    prenomNom: string;
    nomStructure: string;
    numero: string;
    motif: string;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: `Décision sur le dossier ${dto.numero}`,
        salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
        corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 20px;">
                La demande de rattachement de <strong>${echapperHtml(dto.nomStructure)}</strong>
                (dossier <strong>${dto.numero}</strong>) n'a pas été retenue en l'état.
              </p>

              ${blocMotif(dto.motif)}

              <p style="color:#444;font-size:15px;line-height:1.6;margin:0;">
                Vous pouvez déposer une nouvelle demande une fois ce point corrigé.
                Rappelez le numéro ci-dessus si vous souhaitez des précisions.
              </p>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: `Décision sur votre dossier ${dto.numero}`,
        html,
        obligatoire: true,
    });
}

/**
 * Le motif d'une action, tel que l'agent l'a ecrit.
 *
 * Echappe : il est saisi a la main, et une balise copiee depuis un autre
 * document ne doit pas devenir du HTML dans un courriel signe de nous.
 */
function blocMotif(motif: string): string {
    return `
              <div style="background:#fffbeb;border:1px solid #fcd34d;border-left:4px solid #f59e0b;border-radius:8px;padding:14px 18px;margin:0 0 24px;">
                <p style="margin:0 0 6px;color:#92400e;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Motif</p>
                <p style="margin:0;color:#92400e;font-size:14px;line-height:1.6;white-space:pre-line;">${echapperHtml(motif)}</p>
              </div>`;
}

/**
 * Le dossier est en cours de verification, et voici pourquoi.
 *
 * **Le candidat n'a aucun compte : ce courriel est tout ce qu'il voit de
 * l'examen.** Sans lui, il ne sait ni que son dossier est lu, ni ce qu'on
 * attend de lui - une piece illisible, une reference a confirmer.
 */
export async function envoyerSuiviDemandeAgrement(dto: {
    destinataire: string;
    prenomNom: string;
    nomStructure: string;
    numero: string;
    motif: string;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: `Dossier ${dto.numero} en cours de vérification`,
        salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
        corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 20px;">
                La demande de rattachement de <strong>${echapperHtml(dto.nomStructure)}</strong>
                (dossier <strong>${dto.numero}</strong>) est en cours de vérification.
              </p>

              ${blocMotif(dto.motif)}

              <p style="color:#444;font-size:15px;line-height:1.6;margin:0;">
                Vous recevrez notre décision à cette même adresse. Rappelez le
                numéro ci-dessus dans tout échange au sujet de ce dossier.
              </p>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: `Dossier ${dto.numero} en cours de vérification`,
        html,
        obligatoire: true,
    });
}

/**
 * Ou en est la pharmacie qu'un hopital a demande d'ouvrir en son sein.
 *
 * **Ce courriel va a l'administrateur qui l'a demandee, pas au pharmacien.**
 * C'est lui qui a depose la demande et lui qui doit savoir ce qui manque ; le
 * titulaire, lui, ne recoit que ses identifiants, le jour de la validation, et
 * jamais par ce courriel-ci : il ne porte aucun mot de passe.
 */
export async function envoyerSuiviPharmacieHospitaliere(dto: {
    destinataire: string;
    prenomNom: string;
    nomPharmacie: string;
    nomHopital: string;
    numero: string;
    etape: 'RECUE' | 'EN_ANALYSE' | 'VALIDEE' | 'REFUSEE';
    motif?: string;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const pharmacie = `<strong>${echapperHtml(dto.nomPharmacie)}</strong>`;
    const hopital = echapperHtml(dto.nomHopital);
    const textes = {
        RECUE: {
            titre: `Demande reçue - ${dto.numero}`,
            phrase: `La demande d'ouverture de la pharmacie ${pharmacie} au sein de ${hopital} est bien arrivée. Elle va être examinée par l'administration de la plateforme.`,
            suite: 'Vous recevrez sa décision à cette même adresse, et pouvez suivre la demande depuis la page Pharmacies de votre espace.',
        },
        EN_ANALYSE: {
            titre: `Dossier ${dto.numero} en cours d'analyse`,
            phrase: `La demande d'ouverture de la pharmacie ${pharmacie} au sein de ${hopital} est en cours d'analyse.`,
            suite: 'Vous recevrez la décision à cette même adresse.',
        },
        VALIDEE: {
            titre: `Pharmacie ouverte - ${dto.numero}`,
            phrase: `La pharmacie ${pharmacie} est ouverte au sein de ${hopital}.`,
            suite: 'Son pharmacien titulaire a reçu ses identifiants de connexion à sa propre adresse.',
        },
        REFUSEE: {
            titre: `Décision sur le dossier ${dto.numero}`,
            phrase: `La demande d'ouverture de la pharmacie ${pharmacie} au sein de ${hopital} n'a pas été retenue en l'état.`,
            suite: 'Vous pouvez la déposer à nouveau une fois ce point corrigé.',
        },
    }[dto.etape];
    const html = gabaritAgrement({
        nom: identite.nom,
        slogan: identite.slogan,
        titre: textes.titre,
        salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
        corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 20px;">${textes.phrase}</p>

              ${dto.motif ? blocMotif(dto.motif) : ''}

              <p style="color:#444;font-size:15px;line-height:1.6;margin:0;">${textes.suite}</p>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: textes.titre,
        html,
        obligatoire: true,
    });
}

/**
 * La demande est acceptee : le motif, et les identifiants du compte qui vient
 * de naitre.
 *
 * **Un seul courriel, et non deux.** L'acceptation et les identifiants
 * arrivant coup sur coup, le second ferait douter du premier. Le mot de passe
 * temporaire est a changer des la premiere connexion.
 *
 * Pour une compagnie d'assurance, le code retenu figure aussi : c'est celui
 * des cartes de ses assures, et l'administration a pu corriger celui que la
 * compagnie avait propose.
 */
export async function envoyerValidationDemandeAgrement(dto: {
    destinataire: string;
    prenomNom: string;
    nomStructure: string;
    numero: string;
    motif: string;
    telephone: string;
    motDePasseTemporaire: string;
    codeAssureur?: string | null;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const ligneCode = dto.codeAssureur
        ? `
                <tr>
                  <td style="padding:14px 20px;border-bottom:1px solid #e2e8f0;">
                    <span style="color:#64748b;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Code de la compagnie</span><br>
                    <strong style="color:#1e293b;font-size:16px;font-family:monospace;">${echapperHtml(dto.codeAssureur)}</strong>
                  </td>
                </tr>`
        : '';
    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: `Dossier ${dto.numero} accepté`,
        salutation: `Bienvenue, ${echapperHtml(dto.prenomNom)} !`,
        corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 20px;">
                La demande de rattachement de <strong>${echapperHtml(dto.nomStructure)}</strong>
                (dossier <strong>${dto.numero}</strong>) est acceptée. Votre compte
                responsable est créé sur la plateforme ${nom}.
              </p>

              ${blocMotif(dto.motif)}

              <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;margin:0 0 24px;">${ligneCode}
                <tr>
                  <td style="padding:14px 20px;border-bottom:1px solid #e2e8f0;">
                    <span style="color:#64748b;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Téléphone</span><br>
                    <strong style="color:#1e293b;font-size:16px;">${echapperHtml(dto.telephone)}</strong>
                  </td>
                </tr>
                <tr>
                  <td style="padding:14px 20px;">
                    <span style="color:#64748b;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Mot de passe temporaire</span><br>
                    <strong style="color:#1B5E35;font-size:20px;font-family:monospace;letter-spacing:2px;">${dto.motDePasseTemporaire}</strong>
                  </td>
                </tr>
              </table>

              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 24px;">
                Ce mot de passe est à changer dès votre première connexion.
              </p>

              <div style="text-align:center;margin:0 0 8px;">
                <a href="${lienConnexion()}"
                   style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  Se connecter à ${nom}
                </a>
              </div>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: `Dossier ${dto.numero} accepté - vos identifiants ${nom}`,
        html,
        sensible: true,
    });
}

// ── Les candidatures de motards livreurs ─────────────────────────
//
// **Tout ce qui vient du candidat est echappe.** Son nom arrive d'un
// formulaire public : insere tel quel, un `<a href>` dans le prenom
// deviendrait un lien dans un courriel signe de la plateforme.

function echapperHtml(texte: string): string {
    return texte
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/** L'accuse de reception, avec le numero que le motard devra rappeler. */
export async function envoyerAccuseCandidatureLivreur(dto: {
    destinataire: string;
    prenomNom: string;
    numero: string;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: `Candidature reçue - ${dto.numero}`,
        salutation: `Votre candidature est bien arrivée, ${echapperHtml(dto.prenomNom)}`,
        corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 20px;">
                Nous avons reçu votre candidature de livreur sur la plateforme ${nom},
                accompagnée de vos pièces.
              </p>

              <div style="background:#f0fdf4;border:1px solid #86efac;border-radius:8px;padding:16px 20px;margin:0 0 24px;text-align:center;">
                <span style="color:#15803d;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Numéro de dossier</span><br>
                <strong style="color:#15803d;font-size:22px;font-family:monospace;letter-spacing:2px;">${dto.numero}</strong>
              </div>

              <p style="color:#444;font-size:15px;line-height:1.6;margin:0;">
                Votre dossier va être examiné. Si votre candidature est acceptée,
                vous recevrez vos identifiants de connexion à cette même adresse.
              </p>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: `Candidature reçue - dossier ${dto.numero}`,
        html,
        obligatoire: true,
    });
}

/** Les identifiants d'un livreur admis. Il se connecte avec son telephone. */
export async function envoyerIdentifiantsLivreur(dto: {
    destinataire: string;
    prenomNom: string;
    telephone: string;
    motDePasseTemporaire: string;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: `Vos identifiants ${nom}`,
        salutation: `Bienvenue, ${echapperHtml(dto.prenomNom)} !`,
        corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 24px;">
                Votre candidature de livreur a été acceptée. Voici vos identifiants
                de connexion. <strong>Conservez-les précieusement.</strong>
              </p>

              <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;margin:0 0 24px;">
                <tr>
                  <td style="padding:14px 20px;border-bottom:1px solid #e2e8f0;">
                    <span style="color:#64748b;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Téléphone</span><br>
                    <strong style="color:#1e293b;font-size:16px;">${echapperHtml(dto.telephone)}</strong>
                  </td>
                </tr>
                <tr>
                  <td style="padding:14px 20px;">
                    <span style="color:#64748b;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Mot de passe temporaire</span><br>
                    <strong style="color:#1B5E35;font-size:20px;font-family:monospace;letter-spacing:2px;">${echapperHtml(dto.motDePasseTemporaire)}</strong>
                  </td>
                </tr>
              </table>

              <div style="background:#fffbeb;border:1px solid #fcd34d;border-left:4px solid #f59e0b;border-radius:8px;padding:14px 18px;margin:0 0 24px;">
                <p style="margin:0;color:#92400e;font-size:13px;line-height:1.6;">
                  <strong>Important :</strong> lors de votre première connexion, vous devrez changer ce mot de passe temporaire.
                </p>
              </div>

              <div style="text-align:center;margin:0;">
                <a href="${lienConnexion()}"
                   style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  Se connecter à ${nom}
                </a>
              </div>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: `Votre compte livreur ${nom}`,
        html,
        sensible: true,
    });
}

/**
 * Les acces d'un patient dont le dossier vient d'etre cree au comptoir
 * (hopital, clinique, laboratoire autonome). Aucune information medicale :
 * seulement de quoi se connecter, et l'obligation de changer le mot de passe.
 */
export async function envoyerIdentifiantsPatient(dto: {
    destinataire: string;
    prenomNom: string;
    telephone: string;
    motDePasseTemporaire: string;
    nomStructure: string;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: `Votre espace ${nom}`,
        salutation: `Bienvenue, ${echapperHtml(dto.prenomNom)} !`,
        corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 24px;">
                ${echapperHtml(dto.nomStructure || 'Une structure de santé')} vient de créer votre espace patient.
                Vous y retrouverez vos résultats et vos documents. Voici vos identifiants de connexion.
              </p>

              <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;margin:0 0 24px;">
                <tr>
                  <td style="padding:14px 20px;border-bottom:1px solid #e2e8f0;">
                    <span style="color:#64748b;font-size:12px;font-weight:600;">Téléphone</span><br>
                    <strong style="color:#1e293b;font-size:16px;">${echapperHtml(dto.telephone)}</strong>
                  </td>
                </tr>
                <tr>
                  <td style="padding:14px 20px;">
                    <span style="color:#64748b;font-size:12px;font-weight:600;">Mot de passe temporaire</span><br>
                    <strong style="color:#1B5E35;font-size:20px;font-family:monospace;letter-spacing:2px;">${echapperHtml(dto.motDePasseTemporaire)}</strong>
                  </td>
                </tr>
              </table>

              <div style="background:#fffbeb;border:1px solid #fcd34d;border-left:4px solid #f59e0b;border-radius:8px;padding:14px 18px;margin:0 0 24px;">
                <p style="margin:0;color:#92400e;font-size:13px;line-height:1.6;">
                  <strong>Important :</strong> à votre première connexion, vous devrez choisir un nouveau mot de passe.
                </p>
              </div>

              <div style="text-align:center;margin:0;">
                <a href="${lienConnexion()}"
                   style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  Se connecter à ${nom}
                </a>
              </div>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: `Votre espace patient ${nom}`,
        html,
        sensible: true,
    });
}

/** Le refus d'une candidature, avec son motif. */
export async function envoyerRefusCandidatureLivreur(dto: {
    destinataire: string;
    prenomNom: string;
    numero: string;
    motif: string;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: `Décision sur le dossier ${dto.numero}`,
        salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
        corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 20px;">
                Votre candidature de livreur (dossier <strong>${dto.numero}</strong>)
                n'a pas été retenue en l'état.
              </p>

              <div style="background:#fffbeb;border:1px solid #fcd34d;border-left:4px solid #f59e0b;border-radius:8px;padding:14px 18px;margin:0 0 24px;">
                <p style="margin:0 0 6px;color:#92400e;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Motif</p>
                <p style="margin:0;color:#92400e;font-size:14px;line-height:1.6;">${echapperHtml(dto.motif)}</p>
              </div>

              <p style="color:#444;font-size:15px;line-height:1.6;margin:0;">
                Vous pouvez déposer une nouvelle candidature une fois ce point corrigé.
              </p>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: `Décision sur votre dossier ${dto.numero}`,
        html,
        obligatoire: true,
    });
}

// ── Email de bienvenue pour un agent (ASC, Médecin, Pharmacien) ───
export async function envoyerEmailAgent(dto: {
    destinataire: string;
    prenomNom: string;
    role: string;
    nomStructure: string;
    telephone: string;
    motDePasseTemporaire: string;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const roleLabel: Record<string, string> = {
        'ASC': 'Agent de Santé Communautaire',
        'ASC_SUPERVISOR': 'Superviseur ASC',
        'AGENT_ACCUEIL': "Agent d'accueil",
        'CAISSIER': 'Caissier',
        'MEDECIN': 'Médecin',
        'SAGE_FEMME': 'Sage-femme',
        'INFIRMIER': 'Infirmier',
        'PHARMACIEN': 'Pharmacien'
    };

    const html = `
<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f4f6f8;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;padding:40px 20px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.08);">
          <tr>
            <td style="background:linear-gradient(135deg,#0B2618 0%,#1B5E35 100%);padding:40px 40px 30px;text-align:center;">
              <h1 style="color:#ffffff;margin:0;font-size:24px;font-weight:800;">${nom}</h1>
              <p style="color:rgba(255,255,255,0.7);margin:6px 0 0;font-size:13px;">${identite.slogan}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:40px;">
              <h2 style="color:#1B5E35;font-size:20px;margin:0 0 16px;font-weight:700;">Bienvenue, ${echapperHtml(dto.prenomNom)} !</h2>
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 20px;">
                Votre compte <strong>${roleLabel[dto.role] ?? dto.role}</strong> a été créé sur ${nom}
                pour la structure <strong>${echapperHtml(dto.nomStructure)}</strong>.
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;margin:0 0 24px;">
                <tr>
                  <td style="padding:14px 20px;border-bottom:1px solid #e2e8f0;">
                    <span style="color:#64748b;font-size:12px;font-weight:600;text-transform:uppercase;">Téléphone</span><br>
                    <strong style="color:#1e293b;font-size:16px;">${echapperHtml(dto.telephone)}</strong>
                  </td>
                </tr>
                <tr>
                  <td style="padding:14px 20px;">
                    <span style="color:#64748b;font-size:12px;font-weight:600;text-transform:uppercase;">Mot de passe temporaire</span><br>
                    <strong style="color:#1B5E35;font-size:20px;font-family:monospace;letter-spacing:2px;">${dto.motDePasseTemporaire}</strong>
                  </td>
                </tr>
              </table>
              <div style="background:#fffbeb;border:1px solid #fcd34d;border-left:4px solid #f59e0b;border-radius:8px;padding:14px 18px;margin:0 0 24px;">
                <p style="margin:0;color:#92400e;font-size:13px;">⚠️ <strong>Changez ce mot de passe</strong> lors de votre première connexion.</p>
              </div>
              <div style="text-align:center;margin:0 0 24px;">
                <a href="${lienConnexion()}" style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  Se connecter
                </a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;padding:20px 40px;text-align:center;border-top:1px solid #e2e8f0;">
              <p style="margin:0;color:#94a3b8;font-size:12px;">${identite.copyright}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: `Vos identifiants ${nom} - ${dto.nomStructure}`,
        html,
        sensible: true,
    });
}

// ── L'acces d'un medecin a l'historique du patient ──────────────────
/**
 * Le medecin d'un rendez-vous demande a lire l'historique du patient.
 *
 * **Le courriel propose, il ne decide pas** : le lien mene a la page ou le
 * patient accepte ou refuse, une fois connecte. Aucun bouton du courriel
 * n'accorde quoi que ce soit, sans quoi un courriel transfere suffirait a
 * ouvrir un dossier.
 *
 * Ni structure ni motif : un courriel peut etre lu par d'autres que le patient.
 */
export async function envoyerDemandeAccesDossier(dto: {
    destinataire: string;
    prenomNom: string;
    medecin: string;
    quand: string;
    /** P9 : la langue du patient. */
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const lien = `${env.FRONTEND_URL.replace(/\/+$/, '')}/patient/acces-dossier`;
    if (dto.langue === 'en') {
        const html = gabaritAgrement({
            nom,
            slogan: identite.slogan,
            langue: 'en',
            titre: 'A doctor is asking to access your record',
            salutation: `Hello ${echapperHtml(dto.prenomNom)},`,
            corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">
                You have an appointment on <strong>${echapperHtml(dto.quand)}</strong>
                with <strong>${echapperHtml(dto.medecin)}</strong>.
              </p>

              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">
                To care for you better, this doctor is asking to view your
                history: past consultations, test reports, immunisations.
                Without your consent, they only see the current visit.
              </p>

              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 24px;">
                Access lasts until the end of your care, plus thirty days. You
                can withdraw it at any time.
              </p>

              <div style="text-align:center;margin:0 0 8px;">
                <a href="${lien}"
                   style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  Answer the request
                </a>
              </div>`,
        });
        await envoyerCourriel({
            destinataire: dto.destinataire,
            nomDestinataire: dto.prenomNom,
            sujet: `A doctor is asking to access your ${nom} record`,
            html,
        });
        return;
    }
    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: "Un médecin demande l'accès à votre dossier",
        salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
        corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">
                Vous avez rendez-vous le <strong>${echapperHtml(dto.quand)}</strong>
                avec <strong>${echapperHtml(dto.medecin)}</strong>.
              </p>

              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">
                Pour mieux vous soigner, ce médecin demande à consulter votre
                historique : consultations passées, résultats d'examens,
                vaccinations. Sans votre accord, il ne voit que la visite en cours.
              </p>

              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 24px;">
                L'accès dure jusqu'à la fin de votre prise en charge, plus trente
                jours. Vous pouvez le retirer à tout moment.
              </p>

              <div style="text-align:center;margin:0 0 8px;">
                <a href="${lien}"
                   style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  Répondre à la demande
                </a>
              </div>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: `Un médecin demande l'accès à votre dossier ${nom}`,
        html,
    });
}

/**
 * Le mot de passe d'un agent vient d'etre reinitialise par l'administrateur
 * de sa structure. Temporaire : a changer des la connexion.
 */
export async function envoyerReinitialisationAgent(dto: {
    destinataire: string;
    prenomNom: string;
    nomStructure: string;
    motDePasseTemporaire: string;
    /** P9 : la langue du compte de l'agent. */
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    if (dto.langue === 'en') {
        const html = gabaritAgrement({
            nom,
            slogan: identite.slogan,
            langue: 'en',
            titre: 'Your password has been reset',
            salutation: `Hello ${echapperHtml(dto.prenomNom)},`,
            corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">
                The administrator of <strong>${echapperHtml(dto.nomStructure)}</strong> has reset
                your password. Here is your temporary password:
              </p>
              <p style="font-family:monospace;font-size:20px;font-weight:700;letter-spacing:1px;text-align:center;margin:0 0 16px;">
                ${echapperHtml(dto.motDePasseTemporaire)}
              </p>
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 24px;">
                You must change it at your next sign-in. If you did not ask for
                this, tell your administrator.
              </p>
              <div style="text-align:center;margin:0 0 8px;">
                <a href="${lienConnexion()}"
                   style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  Sign in
                </a>
              </div>`,
        });
        await envoyerCourriel({
            destinataire: dto.destinataire,
            nomDestinataire: dto.prenomNom,
            sujet: `Your ${nom} password has been reset`,
            html,
            sensible: true,
        });
        return;
    }
    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: 'Votre mot de passe a été réinitialisé',
        salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
        corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">
                L'administrateur de <strong>${echapperHtml(dto.nomStructure)}</strong> a réinitialisé
                votre mot de passe. Voici votre mot de passe temporaire :
              </p>
              <p style="font-family:monospace;font-size:20px;font-weight:700;letter-spacing:1px;text-align:center;margin:0 0 16px;">
                ${echapperHtml(dto.motDePasseTemporaire)}
              </p>
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 24px;">
                Il est à changer dès votre prochaine connexion. Si vous n'êtes pas à
                l'origine de cette demande, prévenez votre administrateur.
              </p>
              <div style="text-align:center;margin:0 0 8px;">
                <a href="${lienConnexion()}"
                   style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  Se connecter
                </a>
              </div>`,
    });
    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: `Votre mot de passe ${nom} a été réinitialisé`,
        html,
        sensible: true,
    });
}


/**
 * L'avis de suppression d'un compte ou d'une structure (2026-11-29).
 *
 * Envoye **avant** que l'adresse soit liberee, a la personne concernee : le
 * titulaire du compte, ou le responsable de la structure. Le motif y figure :
 * une mesure de cette portee doit pouvoir etre comprise et contestee.
 *
 * Obligatoire : le compte est ferme, la personne n'a plus d'autre moyen de
 * savoir ce qui lui arrive.
 */
export async function envoyerAvisSuppression(dto: {
    destinataire: string;
    prenomNom: string;
    /**
     * COMPTE : le sien. COMPTE_DE_LA_STRUCTURE : celui d'un membre de sa
     * structure, au responsable. STRUCTURE : la structure entiere.
     */
    objet: 'COMPTE' | 'COMPTE_DE_LA_STRUCTURE' | 'STRUCTURE';
    motif: string;
    nomStructure?: string;
    /** Le compte supprime, pour l'avis au responsable. */
    compte?: string;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const structure = dto.nomStructure ? echapperHtml(dto.nomStructure) : '';
    const paragraphe = (texte: string) =>
        `<p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 20px;">${texte}</p>`;

    let titre: string;
    let annonce: string;
    let suite: string;
    if (dto.objet === 'STRUCTURE') {
        titre = 'Structure supprimée';
        annonce = `La structure <strong>${structure}</strong> a été supprimée de la plateforme ${nom},
                ainsi que les comptes de son personnel.`;
        suite = `Les comptes ne permettent plus de se connecter. Les adresses e-mail et les numéros
                de téléphone qu'ils utilisaient sont libérés. L'historique des soins est conservé,
                comme la loi l'exige.`;
    } else if (dto.objet === 'COMPTE_DE_LA_STRUCTURE') {
        titre = 'Compte supprimé dans votre structure';
        annonce = `Le compte de <strong>${echapperHtml(dto.compte ?? '')}</strong>${structure ? `, membre de <strong>${structure}</strong>,` : ''}
                a été supprimé de la plateforme ${nom}.`;
        suite = `Ce compte ne permet plus de se connecter. Son adresse e-mail et son numéro de téléphone
                sont libérés : ils peuvent servir à un nouveau compte. L'historique des soins est conservé.`;
    } else {
        titre = 'Votre compte a été supprimé';
        annonce = `Votre compte${structure ? ` (<strong>${structure}</strong>)` : ''} a été supprimé
                de la plateforme ${nom}.`;
        suite = `Vous ne pouvez plus vous y connecter. Votre adresse e-mail et votre numéro de téléphone
                sont libérés : ils peuvent servir à une nouvelle inscription. L'historique des soins
                est conservé, comme la loi l'exige.`;
    }

    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre,
        salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
        corps: `
              ${paragraphe(annonce)}

              ${blocMotif(dto.motif)}

              ${paragraphe(suite)}
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0;">
                Si vous pensez qu'il s'agit d'une erreur, répondez à ce message.
              </p>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: titre,
        html,
        obligatoire: true,
    });
}

// ── La boite de la structure (messagerie, lot 3, 2026-12-05) ─────────────
//
// Le visiteur a ecrit a une structure depuis la carte ou son QR code.

/**
 * La reponse de la structure au visiteur. Elle part au nom de la structure ;
 * « Repondre a » mene a son adresse de contact quand elle en a une. Le texte
 * vient d'un membre de l'equipe : il est echappe quand meme, et ses retours a
 * la ligne gardes.
 *
 * Sensible : le registre des envois n'en garde ni le sujet ni le texte, qui
 * parle souvent de sante. La reponse elle-meme est gardee, chiffree, dans la
 * boite de la structure.
 */
export async function envoyerReponseBoiteStructure(dto: {
    destinataire: string;
    nomDestinataire: string;
    nomStructure: string;
    sujet: string | null;
    reponse: string;
    /** L'adresse de contact de la structure, si elle en a une. */
    repondreA: string | null;
    /** Le formulaire, pour ecrire de nouveau a la structure. */
    lienEcrire: string;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const structure = echapperHtml(dto.nomStructure);
    const texte = echapperHtml(dto.reponse).replace(/\r?\n/g, '<br>');
    const suite = dto.repondreA
        ? `Pour lui répondre, répondez simplement à ce courriel : votre message ira à ${structure}.`
        : `Pour lui écrire de nouveau, utilisez ce lien : <a href="${dto.lienEcrire}" style="color:#0f766e;">écrire à ${structure}</a>.`;
    const html = gabaritAgrement({
        nom: identite.nom,
        slogan: identite.slogan,
        titre: `Réponse de ${structure}`,
        salutation: `Bonjour ${echapperHtml(dto.nomDestinataire)},`,
        corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">
                <strong>${structure}</strong> répond au message que vous lui avez écrit sur ${identite.nom}.
              </p>
              <div style="background:#f8fafc;border-left:4px solid #0f766e;border-radius:6px;padding:16px 20px;margin:0 0 20px;color:#222;font-size:15px;line-height:1.6;">
                ${texte}
              </div>
              <p style="color:#666;font-size:13px;line-height:1.6;margin:0;">${suite}</p>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.nomDestinataire,
        sujet: dto.sujet ? `Re: ${dto.sujet}` : `Réponse de ${dto.nomStructure}`,
        html,
        sensible: true,
        nomExpediteur: `${dto.nomStructure} via ${identite.nom}`,
        repondreA: dto.repondreA ?? undefined,
    });
}

/**
 * Prevenir la structure qu'un message l'attend. **Rien de ce que le visiteur
 * a ecrit** : un texte tape par n'importe qui ne part pas dans un courriel
 * signe de la plateforme. Le message se lit dans la boite, connecte.
 */
export async function envoyerAlerteBoiteStructure(dto: {
    destinataire: string;
    nomStructure: string;
    lienBoite: string;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const structure = echapperHtml(dto.nomStructure);
    const html = gabaritAgrement({
        nom: identite.nom,
        slogan: identite.slogan,
        titre: 'Un nouveau message vous attend',
        salutation: 'Bonjour,',
        corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 20px;">
                Quelqu'un a écrit à <strong>${structure}</strong> sur ${identite.nom}.
                Le message se lit dans la boîte de la structure, une fois connecté.
              </p>
              <p style="margin:0 0 8px;">
                <a href="${dto.lienBoite}" style="display:inline-block;background:#0f766e;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;">Ouvrir la boîte</a>
              </p>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        sujet: `Nouveau message pour ${dto.nomStructure}`,
        html,
    });
}

// ── Securite S1b (2026-12-06) : compte bloque apres des essais rates ──
/**
 * Prevenir le titulaire que son compte vient d'etre bloque.
 *
 * S'il a lui-meme oublie son mot de passe, il sait quoi faire. Sinon,
 * quelqu'un essaie d'entrer : il doit le savoir et changer son mot de passe.
 * Aucun lien dans le courriel : un pirate imite facilement ce genre d'alerte
 * pour faire cliquer, la personne passe par la plateforme qu'elle connait.
 */
export async function envoyerAlerteBlocageCompte(dto: {
    destinataire: string;
    prenomNom: string;
    /** « 15 minutes », « 1 heure », « 24 heures », deja dans la langue du compte. */
    duree: string;
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const en = dto.langue === 'en';
    const t = en
        ? {
            titre: 'Your account is temporarily locked',
            salutation: `Hello ${echapperHtml(dto.prenomNom)},`,
            p1: `Several wrong passwords were entered on your ${nom} account. To protect it, the account is locked for <strong>${dto.duree}</strong>.`,
            p2: 'If it was you: wait, or use “Forgot password” on the sign-in page.',
            p3: 'If it was not you: someone may be trying to get into your account. Once you can sign in again, change your password and choose one you use nowhere else.',
            sujet: `${nom}: your account is temporarily locked`,
        }
        : {
            titre: 'Votre compte est bloqué pour un moment',
            salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
            p1: `Plusieurs mots de passe faux ont été saisis sur votre compte ${nom}. Pour le protéger, il est bloqué pendant <strong>${dto.duree}</strong>.`,
            p2: 'Si c’était vous : patientez, ou utilisez « Mot de passe oublié » sur la page de connexion.',
            p3: 'Si ce n’était pas vous : quelqu’un essaie peut-être d’entrer dans votre compte. Dès que vous pouvez vous reconnecter, changez votre mot de passe et choisissez-en un que vous n’utilisez nulle part ailleurs.',
            sujet: `${nom} : votre compte est bloqué pour un moment`,
        };
    const paragraphe = (texte: string) =>
        `<p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">${texte}</p>`;

    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: t.titre,
        salutation: t.salutation,
        corps: paragraphe(t.p1) + paragraphe(t.p2) + paragraphe(t.p3),
        langue: dto.langue,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: t.sujet,
        html,
        sensible: true,
    });
}

// ── Securite S1c (2026-12-06) : connexion depuis un appareil inconnu ──
/**
 * Prevenir le titulaire qu'un appareil jamais vu vient d'ouvrir son compte.
 *
 * Si c'est lui, il n'a rien a faire. Sinon, il doit agir vite : changer son
 * mot de passe ferme les autres sessions (S1a). Aucun lien : un pirate imite
 * facilement ce genre d'alerte pour faire cliquer.
 */
export async function envoyerAlerteNouvelleConnexion(dto: {
    destinataire: string;
    prenomNom: string;
    /** « Chrome sur Android », deja dans la langue du compte. */
    appareil: string;
    /** La date et l'heure, deja ecrites dans la langue du compte. */
    quand: string;
    ipAdresse: string | null;
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const en = dto.langue === 'en';
    const ip = dto.ipAdresse ? echapperHtml(dto.ipAdresse) : (en ? 'unknown' : 'inconnue');
    const t = en
        ? {
            titre: 'New sign-in to your account',
            salutation: `Hello ${echapperHtml(dto.prenomNom)},`,
            p1: `Your ${nom} account was just opened from a device we had not seen before.`,
            details: `<strong>Device:</strong> ${echapperHtml(dto.appareil)}<br><strong>When:</strong> ${echapperHtml(dto.quand)} (Conakry time)<br><strong>Internet address:</strong> ${ip}`,
            p2: 'If it was you, there is nothing to do.',
            p3: 'If it was not you: sign in, change your password right away (this signs out every other device), then check “Devices” in your profile.',
            sujet: `${nom}: new sign-in to your account`,
        }
        : {
            titre: 'Nouvelle connexion à votre compte',
            salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
            p1: `Votre compte ${nom} vient d’être ouvert depuis un appareil que nous ne connaissions pas.`,
            details: `<strong>Appareil :</strong> ${echapperHtml(dto.appareil)}<br><strong>Quand :</strong> ${echapperHtml(dto.quand)} (heure de Conakry)<br><strong>Adresse internet :</strong> ${ip}`,
            p2: 'Si c’était vous, vous n’avez rien à faire.',
            p3: 'Si ce n’était pas vous : connectez-vous, changez tout de suite votre mot de passe (cela déconnecte tous les autres appareils), puis vérifiez « Appareils » dans votre profil.',
            sujet: `${nom} : nouvelle connexion à votre compte`,
        };
    const paragraphe = (texte: string) =>
        `<p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">${texte}</p>`;
    const encadre = `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 18px;margin:0 0 16px;color:#334155;font-size:14px;line-height:1.8;">${t.details}</div>`;

    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: t.titre,
        salutation: t.salutation,
        corps: paragraphe(t.p1) + encadre + paragraphe(t.p2) + paragraphe(t.p3),
        langue: dto.langue,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: t.sujet,
        html,
        sensible: true,
    });
}

/**
 * Securite S1d (2026-12-06) : l'alerte d'un compte du back-office quand un
 * code de secours sert, ou quand son code d'application est reinitialise.
 * Aucun lien : on n'apprend pas a cliquer sur un lien recu par courriel.
 */
export async function envoyerAlerteCodeApplication(dto: {
    destinataire: string;
    prenomNom: string;
    evenement: 'SECOURS_UTILISE' | 'REINITIALISE';
    /** Les codes de secours qui restent (SECOURS_UTILISE). */
    restants: number;
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const en = dto.langue === 'en';
    const secours = dto.evenement === 'SECOURS_UTILISE';
    const t = en
        ? (secours
            ? {
                titre: 'A backup code was used',
                p1: `A backup code was just used to sign in to your ${nom} account. ${dto.restants} backup code(s) left.`,
                p2: dto.restants <= 3
                    ? 'You are running low: once signed in, create new backup codes in your profile (“Authenticator app”).'
                    : 'If you lost your phone, ask a super administrator to reset your authenticator app code.',
                p3: 'If it was not you: your password and one of your backup codes are known to someone else. Change your password right away and warn a super administrator.',
                sujet: `${nom}: a backup code was used`,
            }
            : {
                titre: 'Your authenticator app code was reset',
                p1: `The authenticator app code of your ${nom} account was just reset, and all your sessions were closed.`,
                p2: 'At your next sign-in, you will receive a code by email, then set up your authenticator app again.',
                p3: 'If you did not ask for this, warn a super administrator right away.',
                sujet: `${nom}: your authenticator app code was reset`,
            })
        : (secours
            ? {
                titre: 'Un code de secours a été utilisé',
                p1: `Un code de secours vient de servir à ouvrir votre compte ${nom}. Il vous en reste ${dto.restants}.`,
                p2: dto.restants <= 3
                    ? 'Il vous en reste peu : une fois connecté, créez-en de nouveaux dans votre profil (« Code d’application »).'
                    : 'Si vous avez perdu votre téléphone, demandez à un super administrateur de réinitialiser votre code d’application.',
                p3: 'Si ce n’était pas vous : votre mot de passe et l’un de vos codes de secours sont connus de quelqu’un d’autre. Changez tout de suite votre mot de passe et prévenez un super administrateur.',
                sujet: `${nom} : un code de secours a été utilisé`,
            }
            : {
                titre: 'Votre code d’application a été réinitialisé',
                p1: `Le code d’application de votre compte ${nom} vient d’être réinitialisé, et toutes vos sessions ont été fermées.`,
                p2: 'À votre prochaine connexion, vous recevrez un code par e-mail, puis vous referez la mise en place de votre application.',
                p3: 'Si vous ne l’avez pas demandé, prévenez tout de suite un super administrateur.',
                sujet: `${nom} : votre code d’application a été réinitialisé`,
            });
    const paragraphe = (texte: string) =>
        `<p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">${texte}</p>`;

    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: t.titre,
        salutation: en ? `Hello ${echapperHtml(dto.prenomNom)},` : `Bonjour ${echapperHtml(dto.prenomNom)},`,
        corps: paragraphe(echapperHtml(t.p1)) + paragraphe(echapperHtml(t.p2)) + paragraphe(echapperHtml(t.p3)),
        langue: dto.langue,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: t.sujet,
        html,
        sensible: true,
    });
}

/**
 * 2026-12-28 : l'application d'authentification devient obligatoire (EXIGE),
 * ou ne l'est plus (LEVE). `structure` : decide par l'administrateur de la
 * structure pour son personnel ; absent : decide par la plateforme pour les
 * administrateurs de structure. Le courriel dit quoi installer, ce qui se
 * passe a la prochaine connexion, et a qui s'adresser en cas de telephone
 * perdu. Aucun code ni lien de mise en place : tout se fait apres connexion.
 */
export async function envoyerAnnonceCodeApplication(dto: {
    destinataire: string;
    prenomNom: string;
    evenement: 'EXIGE' | 'LEVE';
    /** Le nom de la structure, si c'est elle qui decide. */
    structure?: string | null;
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const en = dto.langue === 'en';
    const s = dto.structure ? echapperHtml(dto.structure) : null;
    const n = echapperHtml(nom);
    const paragraphe = (texte: string) =>
        `<p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">${texte}</p>`;
    const liste = (lignes: string[]) =>
        `<ol style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;padding-left:22px;">${lignes.map((l) => `<li style="margin:0 0 8px;">${l}</li>`).join('')}</ol>`;
    const bouton = (texte: string) => `
              <div style="text-align:center;margin:8px 0 24px;">
                <a href="${lienConnexion()}"
                   style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  ${texte}
                </a>
              </div>`;
    const responsable = s
        ? (en ? `the administrator of ${s}` : `l’administrateur de ${s}`)
        : (en ? 'the super administrator' : 'le super administrateur');

    let titre: string;
    let sujet: string;
    let corps: string;
    if (dto.evenement === 'EXIGE') {
        titre = en ? 'An authenticator app is now required to sign in' : 'L’application d’authentification devient obligatoire';
        sujet = en ? `${nom}: an authenticator app is now required` : `${nom} : l’application d’authentification devient obligatoire`;
        corps = paragraphe(s
            ? (en ? `${s} now requires an authenticator app to sign in to ${n}.` : `${s} exige désormais une application d’authentification pour se connecter à ${n}.`)
            : (en ? `${n} now requires an authenticator app for facility administrator accounts.` : `${n} exige désormais une application d’authentification pour les comptes d’administrateur de structure.`))
            + paragraphe(en
                ? '<strong>What changes:</strong> at your next sign-in, after your password, you will receive a code by email one last time. The screen will then ask you to set up the app. Your current session is not interrupted.'
                : '<strong>Ce qui change :</strong> à votre prochaine connexion, après votre mot de passe, vous recevrez une dernière fois un code par e-mail. L’écran vous demandera ensuite de mettre en place l’application. Votre session en cours n’est pas coupée.')
            + paragraphe(en ? '<strong>How to do it (5 minutes):</strong>' : '<strong>Comment faire (5 minutes) :</strong>')
            + liste(en ? [
                'On your phone, install <strong>Google Authenticator</strong> or <strong>Microsoft Authenticator</strong> (free, on Play Store or App Store).',
                `Sign in to ${n}: your password, then the code received by email.`,
                'Scan the QR code shown on screen with the app, then type the 6 digits it displays.',
                'Write down the 10 backup codes and keep them somewhere safe: each one opens your account once if you do not have your phone.',
            ] : [
                'Sur votre téléphone, installez <strong>Google Authenticator</strong> ou <strong>Microsoft Authenticator</strong> (gratuites, sur Play Store ou App Store).',
                `Connectez-vous à ${n} : votre mot de passe, puis le code reçu par e-mail.`,
                'Scannez avec l’application le QR code affiché à l’écran, puis tapez les 6 chiffres qu’elle montre.',
                'Notez les 10 codes de secours et gardez-les en lieu sûr : chacun ouvre votre compte une fois si vous n’avez pas votre téléphone.',
            ])
            + paragraphe(en
                ? '<strong>Afterwards, at each sign-in:</strong> your password, then the 6 digits shown by the app. No more email code.'
                : '<strong>Ensuite, à chaque connexion :</strong> votre mot de passe, puis les 6 chiffres affichés par l’application. Plus de code par e-mail.')
            + paragraphe(en
                ? `<strong>Phone lost or changed:</strong> ask ${responsable} to reset your authenticator app.`
                : `<strong>Téléphone perdu ou changé :</strong> demandez à ${responsable} de réinitialiser votre application.`)
            + bouton(en ? `Sign in to ${n}` : `Se connecter à ${n}`);
    } else {
        titre = en ? 'Back to the email code' : 'Retour au code par e-mail';
        sujet = en ? `${nom}: the authenticator app is no longer required` : `${nom} : l’application d’authentification n’est plus exigée`;
        corps = paragraphe(s
            ? (en ? `${s} no longer requires an authenticator app to sign in to ${n}.` : `${s} n’exige plus d’application d’authentification pour se connecter à ${n}.`)
            : (en ? `${n} no longer requires an authenticator app for your account.` : `${n} n’exige plus d’application d’authentification pour votre compte.`))
            + paragraphe(en
                ? 'At your next sign-in, after your password, you will again receive a code by email. You can keep the app on your phone: it will no longer be asked for.'
                : 'À votre prochaine connexion, après votre mot de passe, vous recevrez de nouveau un code par e-mail. Vous pouvez garder l’application sur votre téléphone : elle ne sera plus demandée.')
            + paragraphe(en
                ? `If you were not aware of this change, tell ${responsable}.`
                : `Si vous n’êtes pas au courant de ce changement, prévenez ${responsable}.`);
    }

    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre,
        salutation: en ? `Hello ${echapperHtml(dto.prenomNom)},` : `Bonjour ${echapperHtml(dto.prenomNom)},`,
        corps,
        langue: dto.langue,
    });
    await envoyerCourriel({ destinataire: dto.destinataire, nomDestinataire: dto.prenomNom, sujet, html, sensible: true });
}

/**
 * Lot T2 (2026-12-11) : les courriels de la consultation en ligne.
 *
 * - `FIXEE` : l'accueil a accepte, la seance a une heure et un prix.
 * - `RAPPEL_VEILLE` et `RAPPEL_1H` : les rappels avant la seance.
 * - `REFUSEE` : la demande n'a pas abouti.
 * - `INTERROMPUE` (lot T4) : la seance n'a pas pu se faire ; la clinique en
 *   propose une autre, sans nouvelle facture.
 *
 * **Ni etablissement, ni motif de la demande, ni motif du refus** : un
 * courriel se lit parfois par-dessus une epaule. Le refus renvoie a
 * l'espace du patient, ou le motif est ecrit. Jamais de SMS.
 */
// Lot T6 : ANNULEE (le patient a annule), ANNULEE_CLINIQUE (la clinique a
// annule : le patient choisit), ABSENT, REMBOURSEE, REMBOURSEMENT_AUTOMATIQUE
// (pas de choix en 7 jours : remboursement entier demande), PAIEMENT_TARDIF
// (paiement confirme quand la seance ne pouvait plus avoir lieu), SECONDE_CHANCE
// (payee et manquee une premiere fois : la refaire une fois). Sans montant ni motif :
// le detail est dans l'espace du patient.
export type CourrielTeleconsultation =
    | 'FIXEE' | 'RAPPEL_VEILLE' | 'RAPPEL_1H' | 'REFUSEE' | 'INTERROMPUE'
    | 'ANNULEE' | 'ANNULEE_CLINIQUE' | 'ABSENT' | 'REMBOURSEE' | 'REMBOURSEMENT_AUTOMATIQUE' | 'PAIEMENT_TARDIF' | 'SECONDE_CHANCE';

/** Les courriels sans heure ni somme a payer. */
const COURRIELS_SANS_PAIEMENT: CourrielTeleconsultation[] = ['REFUSEE', 'INTERROMPUE', 'ANNULEE', 'ANNULEE_CLINIQUE', 'ABSENT', 'REMBOURSEE', 'REMBOURSEMENT_AUTOMATIQUE', 'PAIEMENT_TARDIF', 'SECONDE_CHANCE'];

export async function envoyerCourrielTeleconsultation(dto: {
    type: CourrielTeleconsultation;
    destinataire: string;
    prenomNom: string;
    /** Le praticien, deja mis en forme (« Dr Diallo »). Absent pour un refus. */
    medecin?: string;
    /** La date et l'heure, deja ecrites dans la langue du patient. */
    quand?: string;
    /** Ce qui reste a payer ; 0 ou absent quand c'est paye. */
    resteGnf?: number;
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const en = dto.langue === 'en';
    const base = env.FRONTEND_URL.replace(/\/+$/, '');
    const aPayer = (dto.resteGnf ?? 0) > 0 && !COURRIELS_SANS_PAIEMENT.includes(dto.type);
    const lien = `${base}${aPayer ? '/patient/paiements' : '/patient/rendez-vous'}`;
    const montant = aPayer
        ? `${(dto.resteGnf ?? 0).toLocaleString(en ? 'en-GB' : 'fr-FR')} GNF`
        : '';
    const quand = echapperHtml(dto.quand ?? '');
    const medecin = echapperHtml(dto.medecin ?? '');

    const textes = en
        ? {
            FIXEE: {
                sujet: `${nom}: your online consultation is booked`,
                titre: 'Your online consultation is booked',
                p1: `Your online consultation is on <strong>${quand}</strong> with <strong>${medecin}</strong>.`,
            },
            RAPPEL_VEILLE: {
                sujet: `${nom}: your online consultation is tomorrow`,
                titre: 'Reminder: online consultation tomorrow',
                p1: `Reminder: your online consultation is on <strong>${quand}</strong> with <strong>${medecin}</strong>.`,
            },
            RAPPEL_1H: {
                sujet: `${nom}: your online consultation starts in one hour`,
                titre: 'Your online consultation starts soon',
                p1: `Your online consultation starts at <strong>${quand}</strong> with <strong>${medecin}</strong>. Find a quiet place and charge your device.`,
            },
            REFUSEE: {
                sujet: `${nom}: your online consultation request`,
                titre: 'Your online consultation request',
                p1: 'Your request could not be accepted. The reason is in your space.',
            },
            INTERROMPUE: {
                sujet: `${nom}: your online consultation could not take place`,
                titre: 'Your online consultation could not take place',
                p1: 'Your online consultation could not take place. The clinic will offer you a new time, at no extra cost: you will not pay again.',
            },
            ANNULEE: {
                sujet: `${nom}: your online consultation is cancelled`,
                titre: 'Your online consultation is cancelled',
                p1: 'Your online consultation is cancelled, as you asked. Whether a refund applies is shown in your space.',
            },
            ANNULEE_CLINIQUE: {
                sujet: `${nom}: the clinic cancelled your online consultation`,
                titre: 'The clinic cancelled your online consultation',
                p1: 'The clinic had to cancel your online consultation. In your space, choose between a full refund and a new time at no extra cost. Without a choice within 7 days, the full refund will be made automatically.',
            },
            ABSENT: {
                sujet: `${nom}: you missed your online consultation`,
                titre: 'You missed your online consultation',
                p1: 'You did not enter the waiting room in time: your online consultation is marked as missed. The clinic’s rule, shown before payment, applies.',
            },
            SECONDE_CHANCE: {
                sujet: `${nom}: you missed your online consultation, you can do it again`,
                titre: 'You can do your consultation again, at no cost',
                p1: 'You did not enter the waiting room in time. Your consultation was paid: you can do it once more, without paying again. In your space, give your availability within 7 days; the clinic will then set the new time.',
            },
            REMBOURSEE: {
                sujet: `${nom}: your refund has been made`,
                titre: 'Your refund has been made',
                p1: 'The refund for your online consultation has been sent to the number you paid with.',
            },
            REMBOURSEMENT_AUTOMATIQUE: {
                sujet: `${nom}: a full refund has been requested`,
                titre: 'A full refund has been requested',
                p1: 'You did not choose within 7 days after the clinic cancelled your online consultation: the full refund has been requested. Its status is in your space.',
            },
            PAIEMENT_TARDIF: {
                sujet: `${nom}: your payment arrived too late`,
                titre: 'Your payment arrived too late',
                p1: 'Your payment was confirmed when your online consultation could no longer take place. It will be refunded in full. Its status is in your space.',
            },
            payer: `To pay before the time of the session: <strong>${montant}</strong>.`,
            bouton: aPayer ? 'Pay now' : 'Open my space',
            salutation: `Hello ${echapperHtml(dto.prenomNom)},`,
        }
        : {
            FIXEE: {
                sujet: `${nom} : votre consultation en ligne est fixée`,
                titre: 'Votre consultation en ligne est fixée',
                p1: `Votre consultation en ligne a lieu le <strong>${quand}</strong> avec <strong>${medecin}</strong>.`,
            },
            RAPPEL_VEILLE: {
                sujet: `${nom} : votre consultation en ligne a lieu demain`,
                titre: 'Rappel : consultation en ligne demain',
                p1: `Rappel : votre consultation en ligne a lieu le <strong>${quand}</strong> avec <strong>${medecin}</strong>.`,
            },
            RAPPEL_1H: {
                sujet: `${nom} : votre consultation en ligne commence dans une heure`,
                titre: 'Votre consultation en ligne approche',
                p1: `Votre consultation en ligne commence à <strong>${quand}</strong> avec <strong>${medecin}</strong>. Installez-vous dans un endroit calme et chargez votre appareil.`,
            },
            REFUSEE: {
                sujet: `${nom} : votre demande de consultation en ligne`,
                titre: 'Votre demande de consultation en ligne',
                p1: 'Votre demande n’a pas pu être acceptée. Le motif est dans votre espace.',
            },
            INTERROMPUE: {
                sujet: `${nom} : votre consultation en ligne n’a pas pu avoir lieu`,
                titre: 'Votre consultation en ligne n’a pas pu avoir lieu',
                p1: 'Votre consultation en ligne n’a pas pu avoir lieu. La clinique va vous proposer une nouvelle heure, sans nouveau paiement.',
            },
            ANNULEE: {
                sujet: `${nom} : votre consultation en ligne est annulée`,
                titre: 'Votre consultation en ligne est annulée',
                p1: 'Votre consultation en ligne est annulée, comme vous l’avez demandé. Le remboursement éventuel est indiqué dans votre espace.',
            },
            ANNULEE_CLINIQUE: {
                sujet: `${nom} : la clinique a annulé votre consultation en ligne`,
                titre: 'La clinique a annulé votre consultation en ligne',
                p1: 'La clinique a dû annuler votre consultation en ligne. Dans votre espace, choisissez entre un remboursement entier et une nouvelle heure, sans nouveau paiement. Sans choix sous 7 jours, le remboursement entier sera fait automatiquement.',
            },
            ABSENT: {
                sujet: `${nom} : consultation en ligne manquée`,
                titre: 'Consultation en ligne manquée',
                p1: 'Vous n’êtes pas entré dans la salle d’attente à temps : votre consultation en ligne est notée « absent ». La règle de la clinique, montrée avant le paiement, s’applique.',
            },
            SECONDE_CHANCE: {
                sujet: `${nom} : consultation manquée, vous pouvez la refaire`,
                titre: 'Vous pouvez refaire votre consultation, sans payer',
                p1: 'Vous n’êtes pas entré dans la salle d’attente à temps. Votre consultation était payée : vous pouvez la refaire une fois, sans payer de nouveau. Dans votre espace, donnez vos disponibilités sous 7 jours ; la clinique fixera ensuite la nouvelle heure.',
            },
            REMBOURSEE: {
                sujet: `${nom} : votre remboursement est fait`,
                titre: 'Votre remboursement est fait',
                p1: 'Le remboursement de votre consultation en ligne a été envoyé au numéro qui a payé.',
            },
            REMBOURSEMENT_AUTOMATIQUE: {
                sujet: `${nom} : le remboursement entier est demandé`,
                titre: 'Le remboursement entier est demandé',
                p1: 'Vous n’avez pas choisi dans les 7 jours après l’annulation par la clinique : le remboursement entier de votre consultation en ligne est demandé. Son état est dans votre espace.',
            },
            PAIEMENT_TARDIF: {
                sujet: `${nom} : votre paiement est arrivé trop tard`,
                titre: 'Votre paiement est arrivé trop tard',
                p1: 'Votre paiement a été confirmé alors que votre consultation en ligne ne pouvait plus avoir lieu. Il vous sera remboursé en entier. Son état est dans votre espace.',
            },
            payer: `À payer avant l’heure de la séance : <strong>${montant}</strong>.`,
            bouton: aPayer ? 'Payer maintenant' : 'Ouvrir mon espace',
            salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
        };
    const t = textes[dto.type];
    const paragraphe = (texte: string) =>
        `<p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">${texte}</p>`;
    const corps = paragraphe(t.p1)
        + (aPayer ? paragraphe(textes.payer) : '')
        + `<div style="text-align:center;margin:8px 0;">
                <a href="${lien}"
                   style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  ${textes.bouton}
                </a>
              </div>`;

    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: t.titre,
        salutation: textes.salutation,
        corps,
        langue: dto.langue,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: t.sujet,
        html,
    });
}

/**
 * Un medecin a accepte une demande au cabinet : le patient apprend son
 * heure. Remplace l'ancien SMS simule (regle du projet : jamais de SMS).
 *
 * **Ni etablissement, ni motif de la demande** : un courriel se lit parfois
 * par-dessus une epaule, et le nom d'un etablissement peut reveler la
 * nature du soin. Le lieu est ecrit dans l'espace du patient.
 */
export async function envoyerCourrielRendezVousCabinet(dto: {
    destinataire: string;
    prenomNom: string;
    /** Le praticien, deja mis en forme (« Dr Diallo »). */
    medecin: string;
    /** La date et l'heure, deja ecrites dans la langue du patient. */
    quand: string;
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const en = dto.langue === 'en';
    const lien = `${env.FRONTEND_URL.replace(/\/+$/, '')}/patient/parcours`;
    const quand = echapperHtml(dto.quand);
    const medecin = echapperHtml(dto.medecin);

    const t = en
        ? {
            sujet: `${nom}: your appointment is booked`,
            titre: 'Your appointment is booked',
            p1: `Your appointment is on <strong>${quand}</strong> with <strong>${medecin}</strong>.`,
            p2: 'Please go to the reception desk when you arrive. The place and details are in your space.',
            bouton: 'Open my space',
            salutation: `Hello ${echapperHtml(dto.prenomNom)},`,
        }
        : {
            sujet: `${nom} : votre rendez-vous est fixé`,
            titre: 'Votre rendez-vous est fixé',
            p1: `Votre rendez-vous a lieu le <strong>${quand}</strong> avec <strong>${medecin}</strong>.`,
            p2: 'Présentez-vous à l’accueil à votre arrivée. Le lieu et les détails sont dans votre espace.',
            bouton: 'Ouvrir mon espace',
            salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
        };
    const paragraphe = (texte: string) =>
        `<p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">${texte}</p>`;
    const corps = paragraphe(t.p1) + paragraphe(t.p2)
        + `<div style="text-align:center;margin:8px 0;">
                <a href="${lien}"
                   style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  ${t.bouton}
                </a>
              </div>`;

    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: t.titre,
        salutation: t.salutation,
        corps,
        langue: dto.langue,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: t.sujet,
        html,
    });
}

/**
 * Les courriels du laboratoire. Remplacent les anciens SMS simules (regle du
 * projet : jamais de SMS).
 *
 * - `INFORMATION` : une information attend le patient dans son espace
 *   (resultats liberes, changement de laboratoire, analyses a realiser).
 *   Le courriel ne dit pas laquelle (EF-11-02).
 * - `RENDEZ_VOUS` : le prelevement a une date. A domicile, on le dit ;
 *   ailleurs, le lieu est dans l'espace du patient.
 * - `URGENT` et `INTERVENTION` : un professionnel doit se connecter. Le
 *   numero de demande est opaque et suffit a retrouver le dossier.
 *
 * **Ni etablissement, ni examen, ni resultat** : un courriel se lit parfois
 * par-dessus une epaule, et le nom d'un laboratoire dit deja la nature du soin.
 */
export type CourrielLaboratoire = 'INFORMATION' | 'RENDEZ_VOUS' | 'URGENT' | 'INTERVENTION';

export async function envoyerCourrielLaboratoire(dto: {
    type: CourrielLaboratoire;
    destinataire: string;
    prenomNom: string;
    /** RENDEZ_VOUS : la date et l'heure, deja ecrites dans la langue du destinataire. */
    quand?: string;
    /** RENDEZ_VOUS : le prelevement a lieu au domicile du patient. */
    aDomicile?: boolean;
    /** URGENT, INTERVENTION : le numero opaque de la demande. */
    numero?: string;
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const en = dto.langue === 'en';
    const base = env.FRONTEND_URL.replace(/\/+$/, '');
    const pro = dto.type === 'URGENT' || dto.type === 'INTERVENTION';
    const lien = pro ? lienConnexion() : `${base}/patient/parcours`;
    const quand = echapperHtml(dto.quand ?? '');
    const numero = echapperHtml(dto.numero ?? '');

    const textes = en
        ? {
            INFORMATION: {
                sujet: `${nom}: new information in your space`,
                titre: 'New information is waiting for you',
                p1: 'New information is waiting for you in your space. Please sign in to read it.',
            },
            RENDEZ_VOUS: {
                sujet: `${nom}: your appointment`,
                titre: 'Your appointment',
                p1: dto.aDomicile
                    ? `Your appointment is on <strong>${quand}</strong> at your home. The instructions are in your space.`
                    : `Your appointment is on <strong>${quand}</strong>. The place and instructions are in your space.`,
            },
            URGENT: {
                sujet: `${nom}: request ${numero} requires your immediate attention`,
                titre: 'Immediate attention required',
                p1: `Request <strong>${numero}</strong> requires your immediate attention. Please sign in.`,
            },
            INTERVENTION: {
                sujet: `${nom}: request ${numero} requires action`,
                titre: 'Action required',
                p1: `Request <strong>${numero}</strong> requires action. Please sign in.`,
            },
            bouton: pro ? 'Sign in' : 'Open my space',
            salutation: `Hello ${echapperHtml(dto.prenomNom)},`,
        }
        : {
            INFORMATION: {
                sujet: `${nom} : une information vous attend`,
                titre: 'Une information vous attend',
                p1: 'Une information vous attend dans votre espace. Connectez-vous pour la lire.',
            },
            RENDEZ_VOUS: {
                sujet: `${nom} : votre rendez-vous`,
                titre: 'Votre rendez-vous',
                p1: dto.aDomicile
                    ? `Votre rendez-vous a lieu le <strong>${quand}</strong> à votre domicile. Les consignes sont dans votre espace.`
                    : `Votre rendez-vous a lieu le <strong>${quand}</strong>. Le lieu et les consignes sont dans votre espace.`,
            },
            URGENT: {
                sujet: `${nom} : la demande ${numero} requiert votre attention immédiate`,
                titre: 'Attention immédiate requise',
                p1: `La demande <strong>${numero}</strong> requiert votre attention immédiate. Connectez-vous.`,
            },
            INTERVENTION: {
                sujet: `${nom} : la demande ${numero} requiert une intervention`,
                titre: 'Intervention requise',
                p1: `La demande <strong>${numero}</strong> requiert une intervention. Connectez-vous.`,
            },
            bouton: pro ? 'Se connecter' : 'Ouvrir mon espace',
            salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
        };
    const t = textes[dto.type];
    const corps = `<p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">${t.p1}</p>`
        + `<div style="text-align:center;margin:8px 0;">
                <a href="${lien}"
                   style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  ${textes.bouton}
                </a>
              </div>`;

    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: t.titre,
        salutation: textes.salutation,
        corps,
        langue: dto.langue,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: t.sujet,
        html,
    });
}

/**
 * Lot T5 (2026-12-12) : une ordonnance redigee pendant une consultation en
 * ligne est disponible dans l'espace du patient. L'e-mail le dit, et rien
 * d'autre : ni numero, ni code de verification, ni etablissement, ni
 * medicament. Le patient lit l'ordonnance une fois connecte.
 */
export async function envoyerCourrielOrdonnanceDisponible(dto: {
    destinataire: string;
    prenomNom: string;
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const en = dto.langue === 'en';
    const lien = `${env.FRONTEND_URL.replace(/\/+$/, '')}/patient/ordonnances`;
    const t = en
        ? {
            sujet: `${nom}: a prescription is available in your space`,
            titre: 'A prescription is available',
            p1: 'A prescription is available in your space. Please sign in to read it.',
            bouton: 'Open my space',
            salutation: `Hello ${echapperHtml(dto.prenomNom)},`,
        }
        : {
            sujet: `${nom} : une ordonnance est disponible dans votre espace`,
            titre: 'Une ordonnance est disponible',
            p1: 'Une ordonnance est disponible dans votre espace. Connectez-vous pour la lire.',
            bouton: 'Ouvrir mon espace',
            salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
        };
    const corps = `<p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">${t.p1}</p>`
        + `<div style="text-align:center;margin:8px 0;">
                <a href="${lien}"
                   style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  ${t.bouton}
                </a>
              </div>`;
    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: t.titre,
        salutation: t.salutation,
        corps,
        langue: dto.langue,
    });
    await envoyerCourriel({ destinataire: dto.destinataire, nomDestinataire: dto.prenomNom, sujet: t.sujet, html });
}

/**
 * S7a (2026-12-13) : une alerte de surveillance, a un super administrateur.
 *
 * **Des chiffres seulement** : le service des alertes ne passe que des lignes
 * deja sans nom, sans donnee medicale, sans adresse IP. Elles sont echappees
 * ici quand meme. Le detail se lit dans le journal, une fois connecte : le
 * lien y mene.
 */
export async function envoyerAlerteSurveillance(dto: {
    destinataire: string;
    sujet: string;
    titre: string;
    lignes: string[];
    lien: string;
    couleur: 'alerte' | 'retour' | 'info';
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const teinte = { alerte: '#b91c1c', retour: '#15803d', info: '#1d4ed8' }[dto.couleur];
    const html = gabaritAgrement({
        nom: identite.nom,
        slogan: identite.slogan,
        titre: echapperHtml(dto.titre),
        salutation: `<span style="color:${teinte};">${echapperHtml(dto.titre)}</span>`,
        corps: `
              <ul style="color:#444;font-size:15px;line-height:1.7;margin:0 0 24px;padding-left:20px;">
                ${dto.lignes.map((l) => `<li>${echapperHtml(l)}</li>`).join('\n                ')}
              </ul>
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 24px;">
                Le détail se lit dans le journal de la plateforme, une fois connecté.
              </p>
              <div style="text-align:center;margin:0 0 8px;">
                <a href="${dto.lien}" style="display:inline-block;background:#1B5E35;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 28px;border-radius:8px;">Ouvrir le journal</a>
              </div>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        sujet: `${dto.sujet} - ${identite.nom}`,
        html,
        obligatoire: true,
    });
}


/**
 * Lot B des parametres (2026-12-15) : un avis a la structure, selon ce que
 * son responsable a choisi de recevoir (demande de rendez-vous, ecart de
 * caisse, resume du stock).
 *
 * **Jamais de contenu medical, ni le nom d'un patient** : un courriel se lit
 * parfois par-dessus une epaule. L'avis dit qu'il y a quelque chose a voir ;
 * le detail se lit dans l'espace de la structure, une fois connecte. Tout
 * texte venu de la base est echappe.
 */
export async function envoyerAvisStructure(dto: {
    destinataire: string;
    nomStructure: string;
    sujet: string;
    titre: string;
    lignes: string[];
    lien: string;
    libelleLien: string;
    /** A2 : la raison de l'envoi, quand ce n'est pas un reglage de la structure. */
    mention?: string;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const html = gabaritAgrement({
        nom: identite.nom,
        slogan: identite.slogan,
        titre: echapperHtml(dto.titre),
        salutation: 'Bonjour,',
        corps: `
              <p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 12px;">
                Pour <strong>${echapperHtml(dto.nomStructure)}</strong> :
              </p>
              <ul style="color:#444;font-size:15px;line-height:1.7;margin:0 0 24px;padding-left:20px;">
                ${dto.lignes.map((l) => `<li>${echapperHtml(l)}</li>`).join('\n                ')}
              </ul>
              <p style="margin:0 0 20px;">
                <a href="${dto.lien}" style="display:inline-block;background:#0f766e;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;">${echapperHtml(dto.libelleLien)}</a>
              </p>
              <p style="color:#777;font-size:13px;line-height:1.5;margin:0;">
                ${echapperHtml(dto.mention ?? "Vous recevez cet avis parce que le responsable de la structure l'a demandé, dans Paramètres, Notifications.")}
              </p>`,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        sujet: `${dto.sujet} - ${identite.nom}`,
        html,
    });
}

/**
 * A4 (2026-12-14) : le code pour changer le numero de telephone du compte.
 *
 * Il part a l'adresse du compte, pas au nouveau numero : aucun SMS ne part
 * (tout passe par e-mail). Le code n'est pas dans l'objet : l'objet s'affiche
 * sur l'ecran verrouille, et ce code change la cle du compte. Aucun lien.
 */
export async function envoyerCodeChangementNumero(dto: {
    destinataire: string;
    prenomNom: string;
    code: string;
    expireDansMinutes: number;
    /** Le nouveau numero, masque : la personne reconnait sa demande. */
    nouveauNumeroMasque: string;
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const en = dto.langue === 'en';
    const numero = echapperHtml(dto.nouveauNumeroMasque);
    const t = en
        ? {
            titre: 'Change of phone number',
            salutation: `Hello ${echapperHtml(dto.prenomNom)},`,
            p1: `You asked to replace the phone number of your ${nom} account with the number ending in ${numero}. Enter this code in the “My profile” window to confirm:`,
            p2: `This code expires in ${dto.expireDansMinutes} minutes. Never give it to anyone.`,
            p3: 'If you did not ask for this, someone knows your password: sign in and change it right away.',
            sujet: `${nom}: change of phone number`,
        }
        : {
            titre: 'Changement de numéro de téléphone',
            salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
            p1: `Vous avez demandé à remplacer le numéro de téléphone de votre compte ${nom} par le numéro qui finit par ${numero}. Saisissez ce code dans la fenêtre « Mon profil » pour confirmer :`,
            p2: `Ce code expire dans ${dto.expireDansMinutes} minutes. Ne le donnez à personne.`,
            p3: 'Si ce n’est pas vous, quelqu’un connaît votre mot de passe : connectez-vous et changez-le tout de suite.',
            sujet: `${nom} : changement de numéro de téléphone`,
        };
    const paragraphe = (texte: string) =>
        `<p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">${texte}</p>`;
    const code = `<div style="text-align:center;margin:20px 0;"><span style="display:inline-block;background:#f0fdf4;border:1px solid #86efac;color:#14532d;font-size:34px;font-weight:800;letter-spacing:8px;padding:16px 24px;border-radius:8px;font-family:Consolas,monospace;">${echapperHtml(dto.code)}</span></div>`;

    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: t.titre,
        salutation: t.salutation,
        corps: paragraphe(t.p1) + code + paragraphe(t.p2) + paragraphe(t.p3),
        langue: dto.langue,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: t.sujet,
        html,
        sensible: true,
    });
}

/**
 * A4 (2026-12-14) : l'avis qui suit un changement de numero. Si ce n'etait pas
 * le titulaire, il le sait. Aucun lien : on n'apprend pas a cliquer sur un
 * lien recu par courriel.
 */
export async function envoyerAvisNumeroChange(dto: {
    destinataire: string;
    prenomNom: string;
    nouveauNumeroMasque: string;
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const en = dto.langue === 'en';
    const numero = echapperHtml(dto.nouveauNumeroMasque);
    const t = en
        ? {
            titre: 'Your phone number was changed',
            salutation: `Hello ${echapperHtml(dto.prenomNom)},`,
            p1: `The phone number of your ${nom} account is now the number ending in ${numero}. Your other devices were signed out.`,
            p2: 'If it was you, there is nothing to do.',
            p3: 'If it was not you: sign in, change your password right away, then check “Devices” in your profile.',
            sujet: `${nom}: your phone number was changed`,
        }
        : {
            titre: 'Votre numéro de téléphone a changé',
            salutation: `Bonjour ${echapperHtml(dto.prenomNom)},`,
            p1: `Le numéro de téléphone de votre compte ${nom} est désormais celui qui finit par ${numero}. Vos autres appareils ont été déconnectés.`,
            p2: 'Si c’était vous, vous n’avez rien à faire.',
            p3: 'Si ce n’était pas vous : connectez-vous, changez tout de suite votre mot de passe, puis vérifiez « Appareils » dans votre profil.',
            sujet: `${nom} : votre numéro de téléphone a changé`,
        };
    const paragraphe = (texte: string) =>
        `<p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">${texte}</p>`;

    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre: t.titre,
        salutation: t.salutation,
        corps: paragraphe(t.p1) + paragraphe(t.p2) + paragraphe(t.p3),
        langue: dto.langue,
    });

    await envoyerCourriel({
        destinataire: dto.destinataire,
        nomDestinataire: dto.prenomNom,
        sujet: t.sujet,
        html,
        obligatoire: true,
    });
}

/**
 * Le changement de nom d'une structure (2026-12-31).
 *
 * - `DEMANDEE` : au super admin, une structure demande a changer de nom.
 * - `ACCEPTEE` / `REFUSEE` : au responsable de la structure, la decision.
 *
 * Le detail (objectif, explication) reste dans l'application : le courriel
 * dit ce qui se passe et ou aller.
 */
export async function envoyerCourrielChangementNom(dto: {
    destinataire: string;
    prenomNom: string;
    evenement: 'DEMANDEE' | 'ACCEPTEE' | 'REFUSEE';
    ancienNom: string;
    nouveauNom: string;
    motif?: string | null;
    langue?: Langue;
}): Promise<void> {
    const identite = await getIdentitePlateforme();
    const nom = identite.nom;
    const en = dto.langue === 'en';
    const ancien = echapperHtml(dto.ancienNom);
    const nouveau = echapperHtml(dto.nouveauNom);
    const paragraphe = (texte: string) =>
        `<p style="color:#444;font-size:15px;line-height:1.6;margin:0 0 16px;">${texte}</p>`;
    const bouton = (texte: string) => `
              <div style="text-align:center;margin:8px 0 24px;">
                <a href="${lienConnexion()}"
                   style="background:#1B5E35;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:700;display:inline-block;">
                  ${texte}
                </a>
              </div>`;

    let titre: string;
    let sujet: string;
    let corps: string;
    if (dto.evenement === 'DEMANDEE') {
        titre = en ? 'A facility asks to change its name' : 'Une structure demande à changer de nom';
        sujet = en ? `${nom}: name change request` : `${nom} : demande de changement de nom`;
        corps = paragraphe(en
            ? `<strong>${ancien}</strong> asks to be renamed <strong>${nouveau}</strong>.`
            : `<strong>${ancien}</strong> demande à s’appeler <strong>${nouveau}</strong>.`)
            + paragraphe(en
                ? 'The purpose and the explanation are in the administration, under “Name change requests”.'
                : 'L’objectif et l’explication sont dans l’administration, rubrique « Demandes de changement de nom ».')
            + bouton(en ? 'Review the request' : 'Examiner la demande');
    } else if (dto.evenement === 'ACCEPTEE') {
        titre = en ? 'Your new name is in place' : 'Votre nouveau nom est en place';
        sujet = en ? `${nom}: name change accepted` : `${nom} : changement de nom accepté`;
        corps = paragraphe(en
            ? `Your facility is now called <strong>${nouveau}</strong> (formerly ${ancien}). The new name appears everywhere from now on; documents already printed keep the old one.`
            : `Votre structure s’appelle désormais <strong>${nouveau}</strong> (auparavant ${ancien}). Le nouveau nom s’affiche partout dès maintenant ; les documents déjà imprimés gardent l’ancien.`);
    } else {
        titre = en ? 'Name change declined' : 'Changement de nom refusé';
        sujet = en ? `${nom}: name change declined` : `${nom} : changement de nom refusé`;
        corps = paragraphe(en
            ? `Your request to rename ${ancien} as <strong>${nouveau}</strong> was declined.`
            : `Votre demande pour renommer ${ancien} en <strong>${nouveau}</strong> a été refusée.`)
            + (dto.motif ? paragraphe(`<strong>${en ? 'Reason' : 'Raison'} :</strong> ${echapperHtml(dto.motif)}`) : '')
            + paragraphe(en
                ? 'You can send a new request from your facility profile.'
                : 'Vous pouvez faire une nouvelle demande depuis le profil de votre structure.');
    }

    const html = gabaritAgrement({
        nom,
        slogan: identite.slogan,
        titre,
        salutation: en ? `Hello ${echapperHtml(dto.prenomNom)},` : `Bonjour ${echapperHtml(dto.prenomNom)},`,
        corps,
        langue: dto.langue,
    });
    await envoyerCourriel({ destinataire: dto.destinataire, nomDestinataire: dto.prenomNom, sujet, html });
}
