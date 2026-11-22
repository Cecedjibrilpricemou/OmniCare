// Le chemin des professionnels depuis le site public (V2).
//
// Au front-office, il mene a la connexion de l'espace pro ; dans la V1, ou
// tout le monde se connecte au meme endroit, il n'existe pas et les liens
// restent ceux d'avant.
import { provideZonelessChangeDetection } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { lienConnexionPro } from './lien-espace-pro';
import { ESPACE_APPLICATION, type EspaceApplication } from './espace-application';

function lien(espace: EspaceApplication, hostname: string): string | null {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: ESPACE_APPLICATION, useValue: espace },
      { provide: DOCUMENT, useValue: { location: { protocol: 'https:', hostname, port: '' } } },
    ],
  });
  return TestBed.runInInjectionContext(() => lienConnexionPro());
}

describe("le lien vers l'espace professionnel", () => {
  it('au front-office : la connexion de l espace pro, en production comme en test', () => {
    expect(lien('front', 'omnicare.pariso.tech')).toBe('https://pro.omnicare.pariso.tech/auth/login');
    expect(lien('front', 'test.omnicare.pariso.tech')).toBe('https://pro-test.omnicare.pariso.tech/auth/login');
  });

  it("dans la V1 : aucun, les liens restent ceux d'avant", () => {
    expect(lien('v1', 'omnicare.pariso.tech')).toBeNull();
  });
});
