// src/services/assistant.service.ts
//
// L'assistant IA, ouvert a tous les comptes (decision du 2026-11-22).
//
// Ce qu'il voit : la conversation que l'ecran lui renvoie, le role de la
// personne et sa langue. **Rien d'autre** - ni nom, ni dossier, ni commande.
// Ce qu'il dit : comment se servir de la plateforme ; **aucun avis medical**
// (la consigne est dans `assistant-guide.ts`).
// Ce qu'on garde : **ni la question ni la reponse** - une ligne par question
// (qui, quand, combien de jetons), pour suivre le cout et tenir la limite
// par jour.
//
// Sans `ANTHROPIC_API_KEY`, l'assistant n'existe pas : l'ecran ne le montre
// pas, et le serveur refuse proprement.
import Anthropic from '@anthropic-ai/sdk';
import type { EtatAssistantView, MessageAssistant, ReponseAssistantView } from '@baobaoheath/shared-types';

import { env } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { JwtPayload } from '../types/auth.types';
import { AppError } from '../utils/app-error';
import { CONSIGNE_COMMUNE, GUIDE_PAR_ROLE, consigneLangue } from './assistant-guide';
import { clientIa, iaDisponible, MODELE_IA } from './ia.service';

/** Une reponse d'assistant reste courte : quelques lignes, quelques etapes. */
const JETONS_REPONSE_MAX = 2000;

/** Minuit, heure de Conakry (UTC) : la limite repart chaque jour. */
function debutDuJour(maintenant = new Date()): Date {
  return new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate()));
}

async function questionsDuJour(idUtilisateur: string): Promise<number> {
  return prisma.usageAssistant.count({ where: { idUtilisateur, creeLe: { gte: debutDuJour() } } });
}

export async function etatAssistant(user: JwtPayload): Promise<EtatAssistantView> {
  const limiteParJour = env.ASSISTANT_QUESTIONS_PAR_JOUR;
  if (!iaDisponible()) return { disponible: false, restantes: 0, limiteParJour };
  const posees = await questionsDuJour(user.userId);
  return { disponible: true, restantes: Math.max(0, limiteParJour - posees), limiteParJour };
}

/** La consigne : commune et guide du role en tete, stables, pour que le cache serve. */
export function consigneSysteme(role: JwtPayload['role'], langue: string): Anthropic.Beta.BetaTextBlockParam[] {
  return [
    { type: 'text', text: `${CONSIGNE_COMMUNE}\n\n${GUIDE_PAR_ROLE[role]}`, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: consigneLangue(langue) },
  ];
}

/** Le texte de la reponse, sans les blocs de reflexion ni de bascule de modele. */
function texteDe(contenu: Anthropic.Beta.BetaContentBlock[]): string {
  return contenu
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
}

const REPONSE_REFUSEE: Record<'fr' | 'en', string> = {
  fr: "Je ne peux pas répondre à cette question. Pour une question de santé, adressez-vous à un professionnel de santé ; en cas d'urgence, rendez-vous au centre de santé ou à l'hôpital le plus proche.",
  en: 'I cannot answer this question. For a health question, please ask a health professional; in an emergency, go to the nearest health centre or hospital.',
};

export async function repondre(
  user: JwtPayload,
  messages: MessageAssistant[],
  langueEcran?: 'fr' | 'en',
): Promise<ReponseAssistantView> {
  if (!iaDisponible()) throw new AppError("L'assistant n'est pas disponible sur cette installation", 503);

  // La langue de l'ecran d'abord : c'est elle qui nomme les menus. Celle du
  // compte sinon.
  const compte = langueEcran ? null : await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { langue: true } });
  const langue = (langueEcran ?? compte?.langue) === 'en' ? 'en' : 'fr';
  const limite = env.ASSISTANT_QUESTIONS_PAR_JOUR;
  const posees = await questionsDuJour(user.userId);
  if (posees >= limite) {
    throw new AppError(
      langue === 'en'
        ? `You have asked the ${limite} questions allowed today. The assistant will be available again tomorrow.`
        : `Vous avez posé les ${limite} questions permises aujourd'hui. L'assistant sera de nouveau disponible demain.`,
      429,
    );
  }

  // La question compte des maintenant : deux envois simultanes ne passent pas
  // tous les deux au-dela de la limite. Elle est rendue si l'IA ne repond pas.
  const usage = await prisma.usageAssistant.create({ data: { idUtilisateur: user.userId }, select: { id: true } });

  let reponse: Anthropic.Beta.BetaMessage;
  try {
    reponse = await clientIa().beta.messages.create({
      model: MODELE_IA,
      max_tokens: JETONS_REPONSE_MAX,
      // Si un controle de securite refuse la demande, l'API la rejoue d'elle-meme
      // sur un modele de repli adapte.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      // Une aide a l'utilisation, pas un raisonnement long : rapide et peu couteux.
      output_config: { effort: 'low' },
      system: consigneSysteme(user.role, langue),
      messages: messages.map((m) => ({ role: m.role, content: m.contenu })),
    });
  } catch (err) {
    await prisma.usageAssistant.delete({ where: { id: usage.id } }).catch(() => undefined);
    // Le contenu de la conversation n'est jamais journalise.
    const statut = err instanceof Anthropic.APIError ? err.status : undefined;
    logger.warn('[ASSISTANT] appel a l IA en echec', { statut, idUtilisateur: user.userId });
    throw new AppError(
      err instanceof Anthropic.RateLimitError
        ? "L'assistant est très demandé en ce moment. Réessayez dans un instant."
        : "L'assistant ne répond pas pour le moment. Réessayez plus tard.",
      503,
    );
  }

  await prisma.usageAssistant.update({
    where: { id: usage.id },
    data: { jetonsEntree: reponse.usage.input_tokens, jetonsSortie: reponse.usage.output_tokens },
  });

  const texte = reponse.stop_reason === 'refusal' ? '' : texteDe(reponse.content);
  return {
    reponse: texte || REPONSE_REFUSEE[langue],
    restantes: Math.max(0, limite - posees - 1),
  };
}
