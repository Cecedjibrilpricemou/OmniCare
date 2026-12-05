// services/qr-public.service.ts — ce qu'une page publique dit d'un QR code
// scanne par n'importe quel telephone (2026-12-04).
//
// Sans connexion, on ne dit que « authentique » et « valide » : ni nom, ni
// donnee medicale, ni taux, ni adresse. Le QR d'une structure (messagerie,
// lot 3) mene a son formulaire « Ecrire a la structure » : il dit seulement
// si elle est active sur la plateforme. Le detail reste dans les espaces des
// professionnels, avec leurs droits habituels.
import { StatutContrat } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { etatPublicCarte } from './assurance.service';
import { TYPES_QR_PUBLIC, type TypeQrPublic, type VerificationQrView } from '@baobaoheath/shared-types';

/** Un cuid ou un jeton base64url : rien d'autre ne va jusqu'a la base. */
const FORME_CODE = /^[A-Za-z0-9_-]{10,128}$/;

export function estTypeQr(t: string): t is TypeQrPublic {
  return (TYPES_QR_PUBLIC as readonly string[]).includes(t);
}

function inconnu(type: TypeQrPublic): VerificationQrView {
  return { type, reconnu: false, valide: false, statut: null, dateFin: null };
}

const compteActif = (u: { estActif: boolean; supprimeLe: Date | null }) => u.estActif && !u.supprimeLe;

export async function verifierQr(type: TypeQrPublic, code: string, maintenant = new Date()): Promise<VerificationQrView> {
  if (!FORME_CODE.test(code)) return inconnu(type);
  const utilisateur = { select: { estActif: true, supprimeLe: true } } as const;

  if (type === 'patient') {
    const p = await prisma.patientProfile.findUnique({ where: { qrCode: code }, select: { utilisateur } });
    if (!p) return inconnu(type);
    return { type, reconnu: true, valide: compteActif(p.utilisateur), statut: null, dateFin: null };
  }

  if (type === 'livreur') {
    const l = await prisma.livreurProfile.findUnique({ where: { qrCode: code }, select: { estActif: true, utilisateur } });
    if (!l) return inconnu(type);
    return { type, reconnu: true, valide: l.estActif && compteActif(l.utilisateur), statut: null, dateFin: null };
  }

  if (type === 'structure') {
    const s = await prisma.structureSante.findUnique({ where: { id: code }, select: { estActive: true, supprimeeLe: true } });
    if (!s) return inconnu(type);
    return { type, reconnu: true, valide: s.estActive && !s.supprimeeLe, statut: null, dateFin: null };
  }

  const c = await etatPublicCarte(code, maintenant);
  if (!c) return inconnu(type);
  return { type, reconnu: true, valide: c.statut === StatutContrat.ACTIF, statut: c.statut, dateFin: c.dateFin };
}
