-- The original seeded operator status note is obsolete (owner, 26 Nov 2026: ImprintSites AI is presented
-- only under its own name). Clear it only if it still holds the seeded text, so a deliberately edited
-- value is preserved. The public config no longer publishes this setting either way.
UPDATE system_settings SET value = '', updated_at = 1795929600000
WHERE key = 'operator_status_note'
  AND value = 'Operated by its founder as an individual (sole proprietor) while business registration is in progress.';
