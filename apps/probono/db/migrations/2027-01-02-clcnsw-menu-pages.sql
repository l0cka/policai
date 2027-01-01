-- The first cloud ingest (2027-01-01 20:00 UTC) read the site menu of Community
-- Legal Centres NSW as 30 news items. Screen them out. They stay stored, so the
-- same links are not taken as new again. Idempotent.
BEGIN;

UPDATE items SET relevant = false, opportunity = false, opportunity_reason = NULL
WHERE source_id = (SELECT id FROM sources WHERE url = 'https://www.clcnsw.org.au/news')
  AND created_at >= '2027-01-01T20:00:00Z' AND created_at < '2027-01-01T21:00:00Z';

-- The same run stored a card's "View more" button as this article's title. The
-- replacement is rebuilt from the article's address.
UPDATE items SET title = 'Governance doesn''t stand still: 9 FAQs to help understand the Government''s new guidance for AI adoption'
WHERE title = 'View more'
  AND url = 'https://www.allens.com.au/insights-news/insights/2025/11/governance-doesnt-stand-still-9-faqs-to-help-understand-the-governments-new-guidance-for-ai-adoption/';

COMMIT;
