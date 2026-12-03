-- Accept complete Card citations across books. Preserve historical book metadata when present.
-- Keep normalization shared by account reconciliation and trusted award issuance.
CREATE OR REPLACE FUNCTION account_private.normalize_card_snapshot(p_card jsonb, p_year_month text)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_doc text;
  v_title text;
  v_image text;
  v_asset text;
  v_alt text;
  v_transcription text;
  v_book text;
  v_reference text;
  v_translation text;
  v_attribution text;
  v_rights text;
  v_themes jsonb;
  v_keywords jsonb;
  v_result jsonb;
BEGIN
  IF p_card IS NULL OR jsonb_typeof(p_card) <> 'object' THEN
    RETURN NULL;
  END IF;

  v_doc := CASE WHEN jsonb_typeof(p_card -> 'cardDocumentId') = 'string'
                THEN p_card ->> 'cardDocumentId' END;
  IF NOT coalesce(account_private.is_valid_card_document_id(v_doc), false) THEN
    RETURN NULL;
  END IF;
  v_title := account_private.nonempty_trimmed(p_card -> 'title');
  IF v_title IS NULL OR jsonb_typeof(p_card -> 'publicationYearMonth') <> 'string'
     OR p_card ->> 'publicationYearMonth' <> p_year_month THEN
    RETURN NULL;
  END IF;

  v_image := account_private.nonempty_trimmed(p_card -> 'imageUrl');
  IF v_image IS NULL
     OR v_image !~ '^https://cdn\.sanity\.io/images/[a-z0-9]+/[a-z0-9_-]+/[a-zA-Z0-9._-]+$' THEN
    RETURN NULL;
  END IF;
  v_asset := account_private.nonempty_trimmed(p_card -> 'assetRevision');
  IF v_asset IS NULL OR v_asset !~ '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$' THEN
    RETURN NULL;
  END IF;

  v_alt := account_private.nonempty_trimmed(p_card -> 'illustrationAlt');
  v_transcription := account_private.nonempty_trimmed(p_card -> 'accessibleTranscription');
  IF v_alt IS NULL OR v_transcription IS NULL OR lower(v_alt) = lower(v_transcription) THEN
    RETURN NULL;
  END IF;

  IF jsonb_typeof(p_card -> 'scripture') IS DISTINCT FROM 'object' THEN
    RETURN NULL;
  END IF;
  v_book := account_private.nonempty_trimmed(p_card -> 'scripture' -> 'book');
  v_reference := account_private.nonempty_trimmed(p_card -> 'scripture' -> 'reference');
  v_translation := account_private.nonempty_trimmed(p_card -> 'scripture' -> 'translation');
  IF v_reference IS NULL OR v_translation IS NULL THEN
    RETURN NULL;
  END IF;

  v_attribution := account_private.nonempty_trimmed(p_card -> 'attribution');
  v_rights := account_private.nonempty_trimmed(p_card -> 'rightsStatus');
  IF v_attribution IS NULL OR v_rights IS NULL THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(p_card -> 'shareEligible') IS DISTINCT FROM 'boolean' THEN
    RETURN NULL;
  END IF;

  v_themes := account_private.normalize_optional_string_array(p_card -> 'theologicalThemes');
  v_keywords := account_private.normalize_optional_string_array(p_card -> 'keywords');
  IF v_themes = 'null'::jsonb OR v_keywords = 'null'::jsonb THEN
    RETURN NULL;
  END IF;

  v_result := jsonb_build_object(
    'cardDocumentId', v_doc,
    'title', v_title,
    'publicationYearMonth', p_year_month,
    'imageUrl', v_image,
    'assetRevision', v_asset,
    'illustrationAlt', v_alt,
    'accessibleTranscription', v_transcription,
    'scripture', jsonb_strip_nulls(jsonb_build_object('book', v_book, 'reference', v_reference, 'translation', v_translation)),
    'attribution', v_attribution,
    'rightsStatus', v_rights,
    'shareEligible', p_card -> 'shareEligible'
  );
  IF v_themes IS NOT NULL THEN
    v_result := v_result || jsonb_build_object('theologicalThemes', v_themes);
  END IF;
  IF v_keywords IS NOT NULL THEN
    v_result := v_result || jsonb_build_object('keywords', v_keywords);
  END IF;
  RETURN v_result;
END
$$;
