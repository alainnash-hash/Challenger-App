-- FUEL THE ASSET: the other episodes that can earn the +10 "I made it and tagged @assethp" points
-- (Nash, 17 Dec: "we have fuel the asset recipe in my downloads. can you add the other 3 in the app too").
-- Ep 1 and Ep 4 are recipes. Ep 2 (Berto's sausages) is a product you buy, with nothing to make, so it
-- has no row and can never earn points. Default 10 points, as for Ep 3. Re-running changes nothing.
insert into public.recipes (slug, title, episode) values
  ('baklava-cream-of-rice', 'Baklava Cream of Rice', 1),
  ('rizogalo', 'Rizogalo', 4)
on conflict (slug) do nothing;
