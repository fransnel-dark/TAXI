-- Schéma de départ. Montants en francs CFA entiers. Heures en timestamptz.

create extension if not exists postgis;
create extension if not exists pg_trgm;
create extension if not exists unaccent;

-- unaccent n'est pas « immutable » ; cette enveloppe permet de l'indexer.
create function sans_accent(t text) returns text
  language sql immutable parallel safe strict
  as $$ select lower(public.unaccent('public.unaccent'::regdictionary, t)) $$;

------------------------------------------------------------------ Comptes

create table utilisateurs (
  id            uuid primary key default gen_random_uuid(),
  telephone     text not null unique,
  nom           text not null default '',
  role_console  text check (role_console in ('operateur', 'admin')),
  bloque        boolean not null default false,
  cree_le       timestamptz not null default now(),
  supprime_le   timestamptz
);

create table codes_connexion (
  id           bigint generated always as identity primary key,
  telephone    text not null,
  application  text not null check (application in ('passager', 'chauffeur', 'console')),
  code_hache   text not null,
  essais       int not null default 0,
  utilise      boolean not null default false,
  expire_le    timestamptz not null,
  cree_le      timestamptz not null default now()
);
create index on codes_connexion (telephone, application, cree_le desc);

create table sessions (
  id              uuid primary key default gen_random_uuid(),
  jeton_hache     text not null unique,
  utilisateur_id  uuid not null references utilisateurs on delete cascade,
  application     text not null check (application in ('passager', 'chauffeur', 'console')),
  cree_le         timestamptz not null default now(),
  vue_le          timestamptz not null default now(),
  expire_le       timestamptz not null
);
create index on sessions (utilisateur_id);

create table fichiers (
  id              uuid primary key default gen_random_uuid(),
  proprietaire_id uuid not null references utilisateurs,
  nature          text not null check (nature in ('voix', 'piece')),
  type_mime       text not null,
  taille          int not null,
  cree_le         timestamptz not null default now()
);

------------------------------------------------------------------ Lieux et prix

create table villes (
  id                text primary key,
  nom               text not null,
  centre            geography(point, 4326) not null,
  rayon_m           int not null default 25000,
  active            boolean not null default false,
  -- Prix à la distance, utilisé quand aucun prix fixe entre deux zones n'existe.
  prix_base         int not null default 1000,
  km_inclus         numeric(5, 1) not null default 5,
  prix_km_sup       int not null default 200,
  supplement_nuit   int not null default 0,
  nuit_debut        int not null default 22 check (nuit_debut between 0 and 23),
  nuit_fin          int not null default 5 check (nuit_fin between 0 and 23)
);

create table zones (
  id        bigint generated always as identity primary key,
  ville_id  text not null references villes,
  nom       text not null,
  centre    geography(point, 4326) not null,
  rayon_m   int not null check (rayon_m between 100 and 20000),
  unique (ville_id, nom)
);

create table tarifs (
  id            bigint generated always as identity primary key,
  ville_id      text not null references villes,
  zone_a        bigint not null references zones on delete cascade,
  zone_b        bigint not null references zones on delete cascade,
  montant       int not null check (montant > 0),
  check (zone_a <= zone_b),
  unique (zone_a, zone_b)
);

create table reperes (
  id          bigint generated always as identity primary key,
  ville_id    text not null references villes,
  nom         text not null,
  autres_noms text not null default '',
  categorie   text not null,
  point       geography(point, 4326) not null,
  verifie     boolean not null default false,
  source      text not null default 'equipe',
  utilisations int not null default 0
);
create index on reperes using gist (point);
create index on reperes using gin (sans_accent(nom || ' ' || autres_noms) gin_trgm_ops);

------------------------------------------------------------------ Chauffeurs

create table chauffeurs (
  utilisateur_id  uuid primary key references utilisateurs,
  ville_id        text not null references villes,
  statut          text not null default 'incomplet'
                  check (statut in ('incomplet', 'a_verifier', 'valide', 'suspendu')),
  motif           text not null default '',
  en_ligne        boolean not null default false,
  point           geography(point, 4326),
  cap             real,
  position_le     timestamptz,
  libre_depuis    timestamptz not null default now(),
  valide_le       timestamptz,
  cree_le         timestamptz not null default now()
);
create index on chauffeurs using gist (point) where en_ligne;

create table vehicules (
  chauffeur_id      uuid primary key references chauffeurs,
  plaque            text not null unique,
  modele            text not null,
  couleur           text not null,
  numero_municipal  text not null default ''
);

create table pieces (
  id            uuid primary key default gen_random_uuid(),
  chauffeur_id  uuid not null references chauffeurs,
  type          text not null check (type in ('permis', 'carte_grise', 'assurance', 'identite', 'photo_vehicule')),
  fichier_id    uuid not null references fichiers,
  expire_le     date,
  statut        text not null default 'recue' check (statut in ('recue', 'acceptee', 'refusee')),
  motif         text not null default '',
  cree_le       timestamptz not null default now(),
  unique (chauffeur_id, type)
);

------------------------------------------------------------------ Courses

create table devis (
  id            uuid primary key default gen_random_uuid(),
  ville_id      text not null references villes,
  demandeur_id  uuid not null references utilisateurs,
  depart_nom    text not null,
  depart_point  geography(point, 4326) not null,
  arrivee_nom   text not null,
  arrivee_point geography(point, 4326) not null,
  distance_m    int not null,
  duree_s       int not null,
  montant       int not null,
  regle         text not null,
  expire_le     timestamptz not null
);

create table missions (
  id               uuid primary key default gen_random_uuid(),
  numero           bigint generated always as identity unique,
  type             text not null default 'course' check (type in ('course', 'colis')),
  canal            text not null check (canal in ('appli', 'telephone')),
  ville_id         text not null references villes,
  etat             text not null default 'recherche' check (etat in
                   ('recherche', 'sans_chauffeur', 'acceptee', 'sur_place', 'en_route', 'arrivee', 'payee', 'litige', 'annulee')),
  passager_id      uuid not null references utilisateurs,
  createur_id      uuid not null references utilisateurs,
  chauffeur_id     uuid references chauffeurs,
  depart_nom       text not null,
  depart_point     geography(point, 4326) not null,
  depart_repere    text not null default '',
  voix_id          uuid references fichiers on delete set null,
  arrivee_nom      text not null,
  arrivee_point    geography(point, 4326) not null,
  distance_m       int not null,
  duree_s          int not null,
  prix             int not null check (prix > 0),
  taux_commission  numeric(4, 1) not null check (taux_commission between 0 and 30),
  commission       int not null check (commission >= 0),
  mode_paiement    text not null check (mode_paiement in ('especes', 'mtn', 'airtel')),
  code_depart      text not null,
  code_essais      int not null default 0,
  tour             int not null default 1,
  recherche_le     timestamptz not null default now(),
  attente_estimee_s int,
  note             int check (note between 1 and 5),
  commentaire      text not null default '',
  -- Colis seulement.
  contenu          text not null default '',
  destinataire_nom text not null default '',
  destinataire_telephone text,
  code_remise      text,
  motif            text not null default '',
  annulee_par      text check (annulee_par in ('passager', 'chauffeur', 'operateur')),
  cle_idempotence  text,
  jeton_suivi      text not null unique,
  cree_le          timestamptz not null default now(),
  acceptee_le      timestamptz,
  sur_place_le     timestamptz,
  demarree_le      timestamptz,
  arrivee_le       timestamptz,
  payee_le         timestamptz,
  annulee_le       timestamptz,
  unique (createur_id, cle_idempotence),
  check (chauffeur_id is not null or etat in ('recherche', 'sans_chauffeur', 'annulee')),
  check (type = 'course' or (destinataire_telephone is not null and code_remise is not null))
);
create index on missions (cree_le desc);
create index on missions (chauffeur_id, cree_le desc);
create index on missions (passager_id, cree_le desc);
create index on missions (etat) where etat in ('recherche', 'sans_chauffeur', 'acceptee', 'sur_place', 'en_route', 'arrivee', 'litige');

-- La base elle-même interdit deux courses en même temps pour une personne.
create unique index une_course_par_chauffeur on missions (chauffeur_id)
  where etat in ('acceptee', 'sur_place', 'en_route', 'arrivee');
create unique index une_course_par_passager on missions (passager_id)
  where etat in ('recherche', 'sans_chauffeur', 'acceptee', 'sur_place', 'en_route', 'arrivee');

create table mission_evenements (
  id          bigint generated always as identity primary key,
  mission_id  uuid not null references missions,
  etat        text not null,
  par         text not null,
  auteur_id   uuid references utilisateurs,
  detail      text not null default '',
  cree_le     timestamptz not null default now()
);
create index on mission_evenements (mission_id, id);

create table offres (
  id            uuid primary key default gen_random_uuid(),
  mission_id    uuid not null references missions,
  chauffeur_id  uuid not null references chauffeurs,
  tour          int not null,
  duree_s       int not null,
  distance_m    int not null,
  reponse       text not null default 'attente' check (reponse in ('attente', 'acceptee', 'refusee', 'expiree', 'retiree')),
  envoyee_le    timestamptz not null default now(),
  expire_le     timestamptz not null,
  repondue_le   timestamptz
);
create index on offres (mission_id, envoyee_le);
create index on offres (chauffeur_id, envoyee_le desc);
create unique index une_offre_par_mission on offres (mission_id) where reponse = 'attente';
create unique index une_offre_par_chauffeur on offres (chauffeur_id) where reponse = 'attente';

create table traces (
  mission_id  uuid not null references missions,
  point       geography(point, 4326) not null,
  cree_le     timestamptz not null default now()
);
create index on traces (mission_id, cree_le);

create table alertes (
  id          uuid primary key default gen_random_uuid(),
  type        text not null check (type in ('sos', 'code_bloque', 'sans_chauffeur', 'litige', 'recharge')),
  mission_id  uuid references missions,
  auteur_id   uuid references utilisateurs,
  par         text not null default 'systeme',
  detail      text not null default '',
  point       geography(point, 4326),
  cree_le     timestamptz not null default now(),
  traitee_le  timestamptz,
  traitee_par uuid references utilisateurs,
  suite       text not null default ''
);
create index on alertes (cree_le desc) where traitee_le is null;

------------------------------------------------------------------ Argent

create table recharges (
  id             uuid primary key default gen_random_uuid(),
  chauffeur_id   uuid not null references chauffeurs,
  operateur      text not null check (operateur in ('mtn', 'airtel')),
  telephone      text not null,
  montant        int not null check (montant > 0),
  etat           text not null default 'attente' check (etat in ('attente', 'reussie', 'echouee')),
  motif          text not null default '',
  verifications  int not null default 0,
  prochaine_le   timestamptz not null default now(),
  cree_le        timestamptz not null default now(),
  terminee_le    timestamptz
);
create index on recharges (prochaine_le) where etat = 'attente';

create table ecritures (
  id            bigint generated always as identity primary key,
  chauffeur_id  uuid not null references chauffeurs,
  type          text not null check (type in ('recharge', 'caisse', 'commission', 'bienvenue', 'bonus', 'correction')),
  montant       int not null check (montant <> 0),
  mission_id    uuid references missions,
  recharge_id   uuid references recharges,
  auteur_id     uuid references utilisateurs,
  motif         text not null default '',
  cree_le       timestamptz not null default now(),
  check (type <> 'commission' or (mission_id is not null and montant < 0)),
  check (type <> 'recharge' or (recharge_id is not null and montant > 0))
);
create index on ecritures (chauffeur_id, id desc);
-- Une commission par course, un crédit par recharge, un seul bonus de bienvenue.
create unique index une_commission_par_mission on ecritures (mission_id) where type = 'commission';
create unique index un_credit_par_recharge on ecritures (recharge_id) where type = 'recharge';
create unique index un_bonus_bienvenue on ecritures (chauffeur_id) where type = 'bienvenue';

create function ecriture_definitive() returns trigger language plpgsql as $$
begin
  raise exception 'Une écriture ne se modifie pas : ajoutez une correction.';
end $$;
create trigger ecritures_definitives before update or delete on ecritures
  for each row execute function ecriture_definitive();

create function solde(c uuid) returns int language sql stable as
  $$ select coalesce(sum(montant), 0)::int from ecritures where chauffeur_id = c $$;

------------------------------------------------------------------ Messages, réglages, journal

create table messages (
  id           bigint generated always as identity primary key,
  telephone    text not null,
  modele       text not null,
  parametres   jsonb not null default '[]',
  texte        text not null,
  mission_id   uuid references missions,
  etat         text not null default 'attente' check (etat in ('attente', 'envoye', 'echoue')),
  canal        text,
  essais       int not null default 0,
  erreur       text not null default '',
  prochain_le  timestamptz not null default now(),
  expire_le    timestamptz not null,
  cree_le      timestamptz not null default now(),
  envoye_le    timestamptz
);
create index on messages (prochain_le) where etat = 'attente';

create table reglages (
  cle      text primary key,
  valeur   int not null,
  minimum  int not null,
  maximum  int not null,
  libelle  text not null,
  unite    text not null
);
insert into reglages (cle, valeur, minimum, maximum, libelle, unite) values
  ('taux_commission', 10, 0, 30, 'Commission sur chaque course', '%'),
  ('bonus_bienvenue', 1000, 0, 20000, 'Crédit offert à la validation du chauffeur', 'F'),
  ('delai_offre', 20, 10, 60, 'Temps laissé au chauffeur pour répondre', 's'),
  ('duree_recherche', 120, 30, 900, 'Durée de recherche avant de prévenir l''opérateur', 's'),
  ('rayon', 3000, 500, 20000, 'Rayon de recherche au départ', 'm'),
  ('rayon_max', 6000, 500, 30000, 'Rayon de recherche élargi', 'm'),
  ('position_fraiche', 60, 15, 600, 'Âge maximum de la position d''un chauffeur', 's'),
  ('attente_passager', 300, 60, 1800, 'Attente avant de pouvoir signaler un passager absent', 's'),
  ('recharge_minimum', 500, 100, 10000, 'Recharge minimum', 'F'),
  ('colis_actif', 0, 0, 1, 'Livraison de colis ouverte aux clients (0 non, 1 oui)', '');

create table journal (
  id         bigint generated always as identity primary key,
  auteur_id  uuid not null references utilisateurs,
  action     text not null,
  objet      text not null,
  detail     jsonb not null default '{}',
  cree_le    timestamptz not null default now()
);
create index on journal (cree_le desc);
