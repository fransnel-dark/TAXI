-- Zones de Pointe-Noire et de Brazzaville, centrées sur les quartiers d'OpenStreetMap (© contributeurs OSM, ODbL).
-- Aucun prix fixe n'est posé ici : il se règle dans la console après le relevé sur le terrain.
-- En attendant, le prix suit la règle à la distance de la ville.
insert into zones (ville_id, nom, centre, rayon_m)
select v, n, st_setsrid(st_makepoint(lon, lat), 4326)::geography, r from (values
  ('pnr', 'Centre-ville', 11.8463242, -4.7983992, 1500),
  ('pnr', 'Lumumba', 11.8667044, -4.7839014, 1200),
  ('pnr', 'Mpita', 11.8602634, -4.8101483, 1400),
  ('pnr', 'OCH', 11.8769434, -4.7949862, 1200),
  ('pnr', 'Matendé', 11.8773967, -4.7766594, 1200),
  ('pnr', 'Loandjili', 11.8732276, -4.7669811, 1300),
  ('pnr', 'Songolo', 11.8583453, -4.7598070, 1400),
  ('pnr', 'Siafoumou', 11.8664283, -4.7260929, 2000),
  ('pnr', 'Mongo Kamba', 11.9198650, -4.7323742, 2000),
  ('pnr', 'Vindoulou', 11.9348691, -4.7044747, 2500),
  ('pnr', 'Mbota', 11.9029185, -4.7728574, 1600),
  ('pnr', 'Voungou', 11.9061061, -4.7912282, 1600),
  ('pnr', 'Tchimbamba', 11.8767353, -4.8256780, 1500),
  ('pnr', 'Mpaka', 11.9002383, -4.8134936, 1600),
  ('pnr', 'Ngoyo', 11.8985174, -4.8430712, 2000),
  ('bzv', 'Centre-ville', 15.2784198, -4.2789627, 1500),
  ('bzv', 'Poto-Poto', 15.2788313, -4.2710658, 1300),
  ('bzv', 'Moungali', 15.2593075, -4.2535689, 1500),
  ('bzv', 'Ouenzé', 15.2840585, -4.2436991, 1500),
  ('bzv', 'Talangaï', 15.2942722, -4.2214088, 2000),
  ('bzv', 'Bacongo', 15.2578784, -4.2932226, 1500),
  ('bzv', 'Makélékélé', 15.2351281, -4.2924387, 1700),
  ('bzv', 'Mfilou', 15.2145154, -4.2186321, 3500),
  ('bzv', 'Madibou', 15.1812696, -4.3087875, 3000)
) as d(v, n, lon, lat, r);
