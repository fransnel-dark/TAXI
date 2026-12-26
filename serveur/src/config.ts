import { z } from 'zod';

const vide = (v: unknown) => (v === '' ? undefined : v);
const texte = z.preprocess(vide, z.string().optional());

const schema = z.object({
  MODE: z.enum(['demo', 'production']).default('production'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  SECRET: z.string().min(16),
  URL_PUBLIQUE: z.string().default('http://localhost:3000'),
  DOSSIER_FICHIERS: z.string().default('./donnees/fichiers'),
  DOSSIER_WEB: z.string().default('../web'),
  VILLE_DEFAUT: z.string().default('pnr'),
  TELEPHONE_ASSISTANCE: z.string().default(''),
  CODES_SANS_LIMITE: z.enum(['oui', 'non']).default('non'),
  LIMITE_CODES_IP: z.coerce.number().int().default(400),
  ORIGINES: z.string().default(''),
  // En démonstration : dossier public où télécharger les APK d'essai.
  APK_URL: z.union([z.literal(''), z.url({ protocol: /^https$/ })]).default(''),
  OSRM_URL: texte,
  CARTE_URL: texte,
  WHATSAPP_JETON: texte,
  WHATSAPP_NUMERO_ID: texte,
  WHATSAPP_URL: z.string().default('https://graph.facebook.com/v23.0'),
  TWILIO_SID: texte,
  TWILIO_JETON: texte,
  TWILIO_EXPEDITEUR: texte,
  TWILIO_URL: z.string().default('https://api.twilio.com'),
  PAWAPAY_JETON: texte,
  PAWAPAY_URL: z.string().default('https://api.sandbox.pawapay.io'),
});

export type Config = ReturnType<typeof lireConfig>;

export function lireConfig(env: NodeJS.ProcessEnv = process.env) {
  const lu = schema.safeParse(env);
  if (!lu.success) {
    throw new Error('Configuration incomplète :\n' + lu.error.issues.map((i) => `  ${i.path.join('.')} : ${i.message}`).join('\n'));
  }
  const c = lu.data;
  const demo = c.MODE === 'demo';
  const whatsapp = !!(c.WHATSAPP_JETON && c.WHATSAPP_NUMERO_ID);
  const sms = !!(c.TWILIO_SID && c.TWILIO_JETON && c.TWILIO_EXPEDITEUR);
  if (!demo) {
    if (c.SECRET.length < 32) throw new Error('SECRET doit compter au moins 32 caractères en production.');
    if (!whatsapp && !sms) throw new Error('En production, configurez WhatsApp ou Twilio : sans eux, personne ne peut se connecter.');
    if (!c.URL_PUBLIQUE.startsWith('https://')) throw new Error('En production, URL_PUBLIQUE doit commencer par https://');
  }
  return { ...c, demo, codesSansLimite: demo && c.CODES_SANS_LIMITE === 'oui', whatsapp, sms, mobileMoney: demo || !!c.PAWAPAY_JETON };
}

export const CONFIG = Symbol('config');
