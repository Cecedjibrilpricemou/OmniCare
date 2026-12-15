// services/entete-documents.service.ts — l'en-tete des documents imprimes
// (lot C des parametres, 2026-12-15).
//
// Ordonnances, recus, factures, comptes rendus et bons d'examen portent deja
// le nom, le logo, les telephones et l'adresse du profil de la structure.
// Son responsable ajoute, s'il le veut, une ligne sous le nom (numero
// d'agrement, specialite) et une mention en pied de page (horaires). La
// ligne « verifiable sur... » reste toujours. Chaque changement va au
// journal d'audit.
import type { EnteteDocumentsDto, EnteteDocumentsView } from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { identiteDocument } from './document-emetteur.service';
import { structureDuResponsable } from './responsable-structure';

const propre = (v: string | null | undefined): string | null => {
  const t = (v ?? '').trim();
  return t ? t : null;
};

async function vue(idStructure: string): Promise<EnteteDocumentsView> {
  const [ligne, identite] = await Promise.all([
    prisma.enteteDocuments.findUnique({ where: { idStructure }, select: { ligneSousNom: true, mentionPied: true } }),
    identiteDocument(idStructure),
  ]);
  return {
    ligneSousNom: ligne?.ligneSousNom ?? null,
    mentionPied: ligne?.mentionPied ?? null,
    apercu: {
      nom: identite.nom, logoUrl: identite.logoUrl, telephone: identite.telephone, emailContact: identite.emailContact,
      copyright: identite.copyright, ...(identite.ligneEntete ? { ligneEntete: identite.ligneEntete } : {}),
    },
  };
}

export async function lireEntete(user: JwtPayload): Promise<EnteteDocumentsView> {
  return vue(await structureDuResponsable(user));
}

export async function definirEntete(user: JwtPayload, dto: EnteteDocumentsDto): Promise<EnteteDocumentsView> {
  const idStructure = await structureDuResponsable(user);
  const avant = await prisma.enteteDocuments.findUnique({ where: { idStructure }, select: { ligneSousNom: true, mentionPied: true } });
  const apres = { ligneSousNom: propre(dto.ligneSousNom), mentionPied: propre(dto.mentionPied) };
  const precedent = { ligneSousNom: avant?.ligneSousNom ?? null, mentionPied: avant?.mentionPied ?? null };
  if (precedent.ligneSousNom === apres.ligneSousNom && precedent.mentionPied === apres.mentionPied) return vue(idStructure);

  await prisma.$transaction([
    prisma.enteteDocuments.upsert({
      where: { idStructure },
      create: { idStructure, ...apres, idModifiePar: user.userId },
      update: { ...apres, idModifiePar: user.userId },
    }),
    prisma.journalAudit.create({
      data: {
        action: 'ENTETE_DOCUMENTS_MODIFIEE', ressource: 'entete_documents', idRessource: idStructure, idUtilisateur: user.userId,
        metadonnees: { avant: precedent, apres },
      },
    }),
  ]);
  return vue(idStructure);
}
