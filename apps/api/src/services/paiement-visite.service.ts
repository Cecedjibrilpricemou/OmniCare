// L'argent des cliniques, lot 3b : le patient paie sa visite en ligne
// (2026-12-03).
//
// Il voit, dans son compte, les factures de ses visites : les actes, le total,
// ce qui est deja paye et ce qui reste. Il paie le reste par Orange Money ou
// MTN : une demande sur son telephone, ou un lien de paiement, selon ce que
// Chap Chap Pay permet a la plateforme. L'argent n'est compte qu'une fois
// l'operateur l'a confirme ; le meme point de decision que la caisse.
//
// Un paiement en ligne n'appartient a aucune caisse : il n'est pas dans le
// tiroir du caissier.
import { limiteAnnulation, type FactureVisitePatientView, type PaiementVisiteLanceView, type PayerFactureVisiteDto } from '@baobaoheath/shared-types';
import { regleDeLaSeance } from './seance-teleconsultation';
import { prisma } from '../config/prisma';
import { ConflictError, NotFoundError, ValidationError } from '../utils/app-error';
import * as chapchap from './chapchap.service';
import { PREFIXE_COMMANDE_VISITE, appliquerStatutEncaissement } from './caisse-clinique.service';
import { prochainNumero } from './numero.service';
import { MIN_MONTANT_PASSERELLE_GNF, ouvrirPaiementMobile } from './paiement.service';
import { paiementsDemoActifs } from './paiement-demo.service';
import { lireReglesDeLaStructure } from './tarifs-clinique.service';
import { resteAPayer as reste } from './part-assureur';
import { actualiserNuits } from './facture-visite.service';

/** Les factures des visites du patient, les plus recentes d'abord. */
export async function mesFacturesVisite(idUtilisateur: string): Promise<FactureVisitePatientView[]> {
  // Lot 7b : les nuits a ce jour, s'il est hospitalise.
  const patient = await prisma.patientProfile.findUnique({ where: { idUtilisateur }, select: { id: true } });
  if (patient) await actualiserNuits({ idPatient: patient.id });
  const factures = await prisma.factureVisite.findMany({
    where: { patient: { idUtilisateur }, statut: { not: 'ANNULEE' }, totalGnf: { gt: 0 } },
    select: {
      id: true, numero: true, creeLe: true, totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true,
      assureur: { select: { nom: true } },
      structure: { select: { nom: true } },
      lignes: { where: { annuleeLe: null }, select: { libelle: true, quantite: true, montantGnf: true }, orderBy: { ajouteeLe: 'asc' } },
      encaissements: { where: { statut: 'EN_ATTENTE', canal: 'EN_LIGNE' }, select: { id: true, montantGnf: true, urlPaiement: true }, orderBy: { creeLe: 'desc' }, take: 1 },
      // Lot T6 : la seance en ligne et sa regle d'annulation, a montrer avant de payer.
      episode: {
        select: {
          rendezVous: {
            where: { mode: 'EN_LIGNE' },
            select: { prevuLe: true, delaiAnnulationHeures: true, remboursementTardifPourcent: true },
            orderBy: { creeLe: 'desc' },
            take: 1,
          },
        },
      },
    },
    orderBy: { creeLe: 'desc' },
    take: 50,
  });
  return factures.map((f) => ({
    id: f.id, numero: f.numero, structure: f.structure.nom, creeLe: f.creeLe.toISOString(), lignes: f.lignes,
    totalGnf: f.totalGnf, remiseGnf: f.remiseGnf, payeGnf: f.payeGnf, resteGnf: reste(f),
    partAssureurGnf: f.partAssureurGnf, assureur: f.assureur?.nom ?? null,
    enAttente: f.encaissements[0] ? { idEncaissement: f.encaissements[0].id, montantGnf: f.encaissements[0].montantGnf, urlPaiement: f.encaissements[0].urlPaiement } : null,
    seanceEnLigne: seanceEnLigne(f.episode?.rendezVous[0]),
  }));
}

/** Lot T6 : la regle d'annulation figee sur la seance, pour l'ecran de paiement. */
function seanceEnLigne(
  rdv: { prevuLe: Date; delaiAnnulationHeures: number | null; remboursementTardifPourcent: number | null } | undefined,
): FactureVisitePatientView['seanceEnLigne'] {
  if (!rdv) return null;
  const regle = regleDeLaSeance(rdv);
  return {
    ...regle,
    prevuLe: rdv.prevuLe.toISOString(),
    limiteAnnulationLe: limiteAnnulation(rdv.prevuLe, regle.delaiHeures).toISOString(),
  };
}

export async function payerFactureVisite(idUtilisateur: string, idFacture: string, dto: PayerFactureVisiteDto): Promise<PaiementVisiteLanceView> {
  if (!chapchap.chapchapEstConfigure() && !(await paiementsDemoActifs())) {
    throw new ConflictError('Le paiement en ligne n est pas encore active : payez a la caisse');
  }
  const f = await prisma.factureVisite.findFirst({
    where: { id: idFacture, patient: { idUtilisateur } },
    select: {
      statut: true, totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true, idStructure: true,
      patient: { select: { utilisateur: { select: { prenom: true, nom: true, telephone: true } } } },
    },
  });
  if (!f) throw new NotFoundError('Facture introuvable');
  if (f.statut !== 'OUVERTE') throw new ConflictError('Cette facture est close');
  const regles = await lireReglesDeLaStructure(f.idStructure);
  if (!regles.modesAcceptes.includes(dto.modePaiement)) throw new ValidationError('Cet etablissement n accepte pas ce mode de paiement');

  const attente = await prisma.encaissementVisite.aggregate({ where: { idFacture, statut: 'EN_ATTENTE' }, _sum: { montantGnf: true } });
  const montant = reste(f) - (attente._sum.montantGnf ?? 0);
  if (montant <= 0) throw new ConflictError('Rien a payer : un paiement attend deja sa confirmation');
  if (montant < MIN_MONTANT_PASSERELLE_GNF) {
    throw new ValidationError(`Le paiement en ligne demande au moins ${MIN_MONTANT_PASSERELLE_GNF} GNF : reglez ce montant a la caisse`);
  }
  const numero = (dto.numero ?? f.patient.utilisateur.telephone).replace(/\s+/g, '');
  if (!/^\+?\d{8,15}$/.test(numero)) throw new ValidationError('Le numero de telephone est invalide');

  const enc = await prisma.$transaction(async (tx) => tx.encaissementVisite.create({
    data: {
      numero: await prochainNumero('RC', tx), idFacture, idStructure: f.idStructure, montantGnf: montant,
      modePaiement: dto.modePaiement, canal: 'EN_LIGNE', statut: 'EN_ATTENTE', numeroPayeur: numero,
    },
    select: { id: true },
  }));
  let op: chapchap.OperationChapChap;
  try {
    op = await ouvrirPaiementMobile({
      montantGnf: montant, modePaiement: dto.modePaiement, numero,
      nomClient: `${f.patient.utilisateur.prenom} ${f.patient.utilisateur.nom}`,
      orderId: PREFIXE_COMMANDE_VISITE + enc.id, description: 'Facture de visite',
    });
    await prisma.encaissementVisite.update({ where: { id: enc.id }, data: { idOperation: op.operationId, urlPaiement: op.urlPaiement || null } });
  } catch (e) {
    await prisma.encaissementVisite.update({ where: { id: enc.id }, data: { statut: 'ECHOUE' } });
    throw e;
  }
  // Deja payee (le mode demo) : confirmee tout de suite, par la decision unique.
  if (chapchap.estPaye(op.statut)) {
    await appliquerStatutEncaissement(enc.id, op.statut!, { referenceTransaction: op.referenceTransaction ?? null });
    return { idEncaissement: enc.id, urlPaiement: null, statut: 'CONFIRME' };
  }
  return { idEncaissement: enc.id, urlPaiement: op.urlPaiement || null, statut: 'EN_ATTENTE' };
}

/** Le patient revient de son paiement : on relit l'etat chez l'operateur. */
export async function verifierPaiementVisite(idUtilisateur: string, idEncaissement: string): Promise<PaiementVisiteLanceView> {
  const e = await prisma.encaissementVisite.findFirst({
    where: { id: idEncaissement, canal: 'EN_LIGNE', facture: { patient: { idUtilisateur } } },
    select: { id: true, statut: true, idOperation: true, urlPaiement: true },
  });
  if (!e) throw new NotFoundError('Paiement introuvable');
  if (e.statut === 'EN_ATTENTE' && e.idOperation) {
    const op = await chapchap.relireOperation(e.idOperation);
    await appliquerStatutEncaissement(e.id, op.statut ?? '', { referenceTransaction: op.referenceTransaction ?? null });
  }
  const apres = await prisma.encaissementVisite.findUniqueOrThrow({ where: { id: e.id }, select: { statut: true } });
  return { idEncaissement: e.id, urlPaiement: e.urlPaiement, statut: apres.statut };
}
