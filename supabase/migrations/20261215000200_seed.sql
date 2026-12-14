insert into rules_versions (reason) values ('Starting rules: the pilot brief with the aggressive risk profile');

-- Each source starts with the weight of four trades.
insert into sources (id, name, alpha, beta, start_trust) values
  ('sec_edgar', 'SEC filings', 3.4, 0.6, 0.85),
  ('press_release', 'Company press releases (PR Newswire)', 3.0, 1.0, 0.75),
  ('alpaca_news', 'Benzinga, through Alpaca', 2.4, 1.6, 0.60);

insert into event_priors (id, start_prior) values
  ('earnings_beat_and_raise', 1), ('guidance_raise', 1), ('acquisition_target', 1), ('buyback_large', 1),
  ('special_dividend', 1), ('fda_approval_or_positive_trial', 1), ('major_contract', 1), ('index_inclusion', 1),
  ('analyst_upgrade', 0.8);

insert into config_state (id) values (1);

-- Fictional families. Shares add up to 100.
insert into families (id, name, share_pct) values
  (1, 'Raman family', 15), (2, 'Subramaniam family', 12), (3, 'Chettiar family', 10), (4, 'Iyer family', 9),
  (5, 'Gounder family', 8), (6, 'Krishnan family', 7), (7, 'Naidu family', 7), (8, 'Palaniswamy family', 6),
  (9, 'Menon family', 5), (10, 'Sundaram family', 5), (11, 'Venkatesh family', 5), (12, 'Balaji family', 4),
  (13, 'Thomas family', 4), (14, 'Rajan family', 3);

-- Context for the daily report. Never used as the reason for a trade.
insert into sources (id, name, alpha, beta, start_trust) values ('fed', 'Federal Reserve announcements', 0, 1, 0);
