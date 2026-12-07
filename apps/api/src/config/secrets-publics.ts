// Les empreintes (SHA-256) des valeurs de secrets publiees dans le depot :
// exemples, tests, CI, documentation, historique compris. Le depot est public,
// donc ces valeurs le sont aussi ; en production, l'API refuse de demarrer
// avec l'une d'elles (voir secrets-production.ts).
//
// Seules les empreintes sont ici : recopier les valeurs ne ferait que les
// republier. Le test s3-secrets-publics verifie que toute valeur de secret
// ecrite dans un fichier suivi y figure : en ajouter une sans la declarer ici
// fait echouer la CI.
export const EMPREINTES_DES_SECRETS_PUBLICS: ReadonlySet<string> = new Set([
  '0e7bf8051fbb559959d6da1e2e1fea31bf8d20e486590897f948befee0bdab5b',
  '0e9f6d9084d68bb761a17cbbb8ed41f035ce4ea4fd11bbe1ffb2ef34f8462065',
  '2ae1fc43246373ba2c857c0bb1a9d19086d3e9c2a2b8ca3e4328867580cdb658',
  '2f79f67069d5bda6351fabf2b3c7e33e9e9a31fbdc96e004bd67bd8f7fce08e4',
  '380862c046c3ec91df68725fd25f074a3df1aae3a898e003c28af6fc3c73bdaa',
  '3cc7baed2d2eed1fe85da4948642aaed12ed3c28253c8941f468987fa4035b82',
  '3d521b0b612f5e2a897357341eee32f35b8ae126245e2575ac7d289d95bc5bcf',
  '426a5fa246bf374fdfb1a140687a0e70ec486db41a75f5d76a90a5245a3ce225',
  '453e32ce63b9f80b92cc41a1149b5adfd7a5594f185b7a6be37f6ed6009667f6',
  '4ddd7ace74717ec20a1e91f5b051bab7c7cc2dd01112f3c70c42db3663f12f76',
  '50200fa44901a190918fbc420110d1a6e22c9c8cf5c65d57de7dd91ea71139b3',
  '5c3ac8014619a3f7e24f5c72362337af8664b67d07581d3400824376480ef359',
  '75134ed253d4723496729ca2d88e24b8b13073f3c334e4367424e7dc536602fc',
  '7921337ba95ddf769bf22e25545c8600de268986b26bd1d7c4ee5aba114fcbe8',
  '92dfb79fb084ce63f7b117739756c18731542a00fc1a6b8bc4de7ffe818604d0',
  '93bf5a1cbda15986d4e6e20ad65fc7750c01b6a9209ea333738b0f2f0ec569c6',
  '95703d2607fa46333155c48170c670454826555ee715576dd43e1dadb8e465c7',
  '95a23bcb184e525085144ffd1c8582a0f79c44dd45c544a3a974f4202f723852',
  'a4df37704210c951383bfac6e14058b0621b948bbbd91c50083c83243bc28c70',
  'a8ae6e6ee929abea3afcfc5258c8ccd6f85273e0d4626d26c7279f3250f77c8e',
  'ab28be7e3386898e1e80f6ab5d19b3b10a1586dc7aaba3fb4e4af4c292572ae0',
  'b552b42696e9f8475ba9e074852509f61f9151841adbc06b30b810943c3e3336',
  'b8590e38464f3b1f25167203502a2eb05d5b46f382af130f5c31f8a1ed15d5ff',
  'dc09dd519c77640e4a21a5061ea9f72821b4354de982796afef96a7d737b53e5',
  'e49badc7ee5afd23d206d6054718f396187626edbbf5c8c52c92f113fdd3c2f0',
  'e778f95f0bb15d7fbc6531b7e0fa55dc502822379c0b0c167aea4f74e60cda1d',
  'eb045d78d273107348b0300c01d29b7552d622abbc6faf81b3ec55359aa9950c',
  'f17b0114b3c6ef7690bf0a465d28c0974a76042df9253b9eeb585c24612653c2',
  'f7366528d26322d30d6a36af2f823dd6ba062ea67dda1ae0088946704ed7dfb8',
]);
