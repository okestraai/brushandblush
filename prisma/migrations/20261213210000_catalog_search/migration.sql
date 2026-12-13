-- catalog-gate (M2, CAT-2): PostgreSQL full-text search over title, tags and description.
-- An IMMUTABLE wrapper lets us index the expression without a stored column, so schema.prisma is unchanged.
-- Weights: title A, tags B, description C. Queries must call bb_design_tsv(title, description, tags) verbatim
-- so the planner uses the GIN index below.
CREATE OR REPLACE FUNCTION bb_design_tsv(title text, description text, tags text[])
RETURNS tsvector
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT setweight(to_tsvector('english'::regconfig, coalesce(title, '')), 'A')
      || setweight(to_tsvector('english'::regconfig, coalesce(array_to_string(tags, ' '), '')), 'B')
      || setweight(to_tsvector('english'::regconfig, coalesce(description, '')), 'C')
$$;

CREATE INDEX IF NOT EXISTS "designs_search_idx" ON "designs" USING GIN (bb_design_tsv("title", "description", "tags"));

-- Listing hot path: published, non-custom designs of one audience, by popularity / recency.
CREATE INDEX IF NOT EXISTS "designs_listing_idx" ON "designs" ("storefront", "audience", "status", "popularity" DESC)
  WHERE "is_custom" = false;
