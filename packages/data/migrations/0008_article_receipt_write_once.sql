-- T05 IR-03: narrowly protect the existing non-secret receipt commitment.
-- No data rewrite/backfill, no SECURITY DEFINER, no grant or RLS changes.
-- This does not establish trusted execution against a compromised application role.
CREATE FUNCTION app.guard_article_receipt_commitment() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.target ? 'article_receipt_hash' THEN
      RAISE EXCEPTION 'article receipt commitment cannot be initialized on insert'
        USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.target ? 'article_receipt_hash' THEN
    -- Preserve the commitment and its approved destination metadata. Normal
    -- state/result/attempt/version transitions leave target unchanged.
    IF NEW.target IS DISTINCT FROM OLD.target THEN
      RAISE EXCEPTION 'article receipt commitment and target are write-once'
        USING ERRCODE = 'restrict_violation';
    END IF;
  ELSIF NEW.target ? 'article_receipt_hash' THEN
    IF jsonb_typeof(NEW.target) IS DISTINCT FROM 'object' OR
       jsonb_typeof(NEW.target->'article_receipt_hash') IS DISTINCT FROM 'string' OR
       (NEW.target->>'article_receipt_hash') !~ '^[0-9a-f]{64}$' OR
       jsonb_typeof(OLD.target->'content_authority_binding') IS DISTINCT FROM 'string' OR
       (OLD.target->>'content_authority_binding') !~ '^[0-9a-f]{64}$' OR
       (NEW.target - 'article_receipt_hash') IS DISTINCT FROM OLD.target OR
       OLD.state <> 'executing' OR NEW.state <> 'executing' OR
       OLD.action_type <> 'article_publish' OR NEW.action_type <> OLD.action_type OR
       OLD.channel <> 'website' OR NEW.channel <> OLD.channel OR
       OLD.format <> 'article' OR NEW.format <> OLD.format OR
       OLD.is_sample OR NEW.is_sample OR NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'invalid article receipt commitment initialization'
        USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER action_intents_receipt_write_once
  BEFORE INSERT OR UPDATE ON action_intents
  FOR EACH ROW EXECUTE FUNCTION app.guard_article_receipt_commitment();
