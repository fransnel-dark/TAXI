-- OSRM ignore la circulation et annonce des durées deux fois trop courtes en ville. À ajuster avec de vrais trajets chronométrés.
insert into reglages (cle, valeur, minimum, maximum, libelle, unite) values
  ('vitesse_ville', 22, 8, 50, 'Vitesse moyenne d''un taxi en ville, pour annoncer les durées', 'km/h');
