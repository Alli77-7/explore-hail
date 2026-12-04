USE explore_hail;

-- Public establishments can appear in the catalog before they receive a login account.
ALTER TABLE service_providers MODIFY user_id INT NULL;
