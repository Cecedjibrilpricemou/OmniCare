// src/config/adresse-facultative.ts
//
// Une adresse facultative qui ne doit **jamais** empecher l'API de demarrer.
//
// Le 2026-11-22, `PRO_URL` et `ADMIN_URL` mal saisies dans Dokploy ont arrete
// toute la plateforme : l'API refusait de demarrer pour de simples liens de
// courriel. Les guillemets et les espaces autour sont retires - c'est la faute
// de saisie la plus courante - et une adresse vraiment invalide est ignoree
// avec un avertissement : les liens vont alors a FRONTEND_URL.
//
// A part de env.ts, qui valide tout l'environnement des son import : la regle
// se teste ainsi seule.
import { z } from 'zod';

export function adresseFacultative(nom: string) {
  // `.optional()` : une variable absente de l'environnement est permise. Sans
  // lui, zod la refusait dans l'objet de configuration (« expected
  // nonoptional »), et l'API ne demarrait plus du tout sans PRO_URL.
  return z.string().optional().transform((v): string | undefined => {
    if (v === undefined) return undefined;
    const t = v.trim().replace(/^["']+|["']+$/g, '').trim().replace(/\/+$/, '');
    if (!t) return undefined;
    try {
      const url = new URL(t);
      if (url.protocol === 'https:' || url.protocol === 'http:') return t;
    } catch {
      // adresse illisible : signalee ci-dessous
    }
    console.warn(`${nom} ignoree : « ${t} » n'est pas une adresse (attendu : https://...). Les liens des courriels iront a FRONTEND_URL.`);
    return undefined;
  });
}
