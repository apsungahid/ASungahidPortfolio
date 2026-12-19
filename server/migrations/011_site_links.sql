-- Social and other links as a list the owner can grow (several accounts on one platform):
-- [{ "platform": "instagram", "label": "@name", "url": "https://..." }, ...] in the order shown.
-- The old instagram / facebook / facebook_share columns are copied in once and then no longer used.
ALTER TABLE site ADD COLUMN links_json TEXT NOT NULL DEFAULT '[]';

UPDATE site SET links_json = (
  SELECT COALESCE(json_group_array(json(v)), '[]') FROM (
    SELECT 1 AS n, json_object('platform', 'instagram', 'label', NULL, 'url', instagram) AS v FROM site WHERE id = 1 AND instagram LIKE 'https://%'
    UNION ALL SELECT 2, json_object('platform', 'facebook', 'label', NULL, 'url', facebook) FROM site WHERE id = 1 AND facebook LIKE 'https://%'
    UNION ALL SELECT 3, json_object('platform', 'facebook', 'label', NULL, 'url', facebook_share) FROM site WHERE id = 1 AND facebook_share LIKE 'https://%' AND facebook_share IS NOT facebook
    ORDER BY n
  )
) WHERE id = 1;
