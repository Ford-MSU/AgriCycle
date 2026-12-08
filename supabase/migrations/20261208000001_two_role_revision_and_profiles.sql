-- ============================================================================
-- AgriCycle Migration: 20261208000001_two_role_revision_and_profiles.sql
-- Community-Based Biomass Information Management and Market Linkage System
-- ============================================================================
-- Purpose (Prompt 0 & Prompt 3 Incremental Revision):
--   Non-destructive, incremental migration preserving ALL existing tables,
--   historical accounts, biomass records, validation history, and audit logs.
--
--   1. Approved Authenticated Roles (2 active roles only):
--      - COORDINATOR (LGU Biomass Coordinator)
--      - BUYER (Buyer)
--      Retired roles ('ADMINISTRATOR', 'LGU') are preserved in the enum and
--      historical records for audit traceability, NEVER deleted or silently
--      reassigned, and denied active operational access via RLS & RPCs.
--   2. Explicit Validation Authority:
--      - Adds profiles.validation_authority (DEFAULT false) so validation
--        authority is explicitly authorized rather than inferred solely from
--        Coordinator role existence.
--   3. User Profile Support (Prompt 3):
--      - Adds avatar_url, contact_phone, organization_name, position_title,
--        lgu_office, assigned_scope, and last_login_at to public.profiles.
--      - Users can update only permitted personal/organization fields via RLS
--        and update_own_profile(), and CANNOT self-assign role, active status,
--        LGU assignment, or validation_authority.
--   4. Public Overview RPC update:
--      - Preserves read-only sanitized access without exposing private fields.
-- ============================================================================

-- ============================================================================
-- SECTION 1: Extend public.profiles Non-Destructively
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_url TEXT,
  ADD COLUMN IF NOT EXISTS contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS organization_name TEXT,
  ADD COLUMN IF NOT EXISTS position_title TEXT,
  ADD COLUMN IF NOT EXISTS lgu_office TEXT,
  ADD COLUMN IF NOT EXISTS assigned_scope TEXT,
  ADD COLUMN IF NOT EXISTS validation_authority BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;

-- Explicitly authorize existing active COORDINATOR accounts that already held
-- validation responsibility prior to this column being added.
UPDATE public.profiles
SET validation_authority = true
WHERE role = 'COORDINATOR'::public.user_role
  AND is_active = true
  AND validation_authority = false;

-- Ensure retired roles and buyers never carry validation_authority
UPDATE public.profiles
SET validation_authority = false
WHERE role IS DISTINCT FROM 'COORDINATOR'::public.user_role
  AND validation_authority = true;

-- ============================================================================
-- SECTION 2: Harden Role & Profile Security Triggers and Self-Service RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.role
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.is_active = true
    AND p.role IN ('COORDINATOR'::public.user_role, 'BUYER'::public.user_role)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_user_has_validation_authority()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (
      SELECT (p.role = 'COORDINATOR'::public.user_role AND p.is_active = true AND p.validation_authority = true)
      FROM public.profiles p
      WHERE p.id = auth.uid()
      LIMIT 1
    ),
    false
  );
$$;

REVOKE EXECUTE ON FUNCTION public.current_user_has_validation_authority() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_has_validation_authority() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.enforce_profile_role_security()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_uid UUID := auth.uid();
  v_jwt_role TEXT := COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    NULLIF((NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'), ''),
    ''
  );
  v_caller_role public.user_role;
BEGIN
  IF v_caller_uid IS NOT NULL THEN
    -- Allow controlled server RPC updates for login timestamps or service-level provisioning
    IF (
      current_setting('agricycle.login_timestamp_rpc', true) = 'true'
      OR current_setting('agricycle.admin_role_assignment', true) = 'true'
      OR current_setting('agricycle.admin_active_status', true) = 'true'
    )
    AND current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
      RETURN NEW;
    END IF;

    v_caller_role := public.current_user_role();

    IF TG_OP = 'INSERT' THEN
      IF NEW.id IS DISTINCT FROM v_caller_uid THEN
        RAISE EXCEPTION 'Unauthorized: Cannot create a profile for another user.';
      END IF;
      -- Public self-registration is strictly restricted to BUYER accounts
      IF NEW.role IS DISTINCT FROM 'BUYER'::public.user_role THEN
        RAISE EXCEPTION 'Unauthorized: Self-registration is restricted to Buyer accounts.';
      END IF;
      NEW.organization_id := NULL;
      NEW.lgu_office := NULL;
      NEW.assigned_scope := NULL;
      NEW.validation_authority := false;
      NEW.is_active := true;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.id IS DISTINCT FROM OLD.id THEN
        RAISE EXCEPTION 'Unauthorized: Profile ID cannot be modified.';
      END IF;
      IF OLD.id IS DISTINCT FROM v_caller_uid THEN
        RAISE EXCEPTION 'Unauthorized: You may only update your own profile.';
      END IF;
      IF v_caller_role IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Inactive or retired accounts cannot update profile details.';
      END IF;
      IF NEW.role IS DISTINCT FROM OLD.role THEN
        RAISE EXCEPTION 'Unauthorized: System role cannot be modified through profile updates.';
      END IF;
      IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
        RAISE EXCEPTION 'Unauthorized: Organization assignment cannot be self-modified.';
      END IF;
      IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
        RAISE EXCEPTION 'Unauthorized: Account active status cannot be self-modified.';
      END IF;
      IF NEW.lgu_office IS DISTINCT FROM OLD.lgu_office
         OR NEW.assigned_scope IS DISTINCT FROM OLD.assigned_scope THEN
        RAISE EXCEPTION 'Unauthorized: Assigned LGU office and authorized scope cannot be self-modified.';
      END IF;
      IF NEW.validation_authority IS DISTINCT FROM OLD.validation_authority THEN
        RAISE EXCEPTION 'Unauthorized: Validation authority cannot be self-granted or self-modified.';
      END IF;
      IF NEW.last_login_at IS DISTINCT FROM OLD.last_login_at THEN
        RAISE EXCEPTION 'Unauthorized: Last login timestamp is managed by the authentication service.';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  IF v_jwt_role = 'anon' OR current_user IN ('anon', 'authenticated') OR session_user = 'anon' THEN
    RAISE EXCEPTION 'Unauthorized: Anonymous API callers cannot modify user profiles or roles.';
  END IF;

  IF (session_user = 'supabase_auth_admin' OR current_user = 'supabase_auth_admin') AND v_jwt_role = '' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.role := 'BUYER'::public.user_role;
      NEW.validation_authority := false;
      RETURN NEW;
    ELSIF TG_OP = 'UPDATE' AND (
      NEW.role IS DISTINCT FROM OLD.role
      OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
      OR NEW.is_active IS DISTINCT FROM OLD.is_active
      OR NEW.lgu_office IS DISTINCT FROM OLD.lgu_office
      OR NEW.assigned_scope IS DISTINCT FROM OLD.assigned_scope
      OR NEW.validation_authority IS DISTINCT FROM OLD.validation_authority
    ) THEN
      RAISE EXCEPTION 'Unauthorized: Auth trigger cannot modify role, assignments, or validation authority.';
    END IF;
    RETURN NEW;
  END IF;

  IF v_jwt_role = 'service_role'
     OR (
       v_jwt_role = ''
       AND current_user IN ('postgres', 'supabase_admin', 'service_role')
     ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Unauthorized: Unrecognized caller context cannot modify user profiles or roles.';
END;
$$;

-- Prevent authenticated users from invoking legacy admin RPCs
REVOKE EXECUTE ON FUNCTION public.admin_assign_user_role(TEXT, public.user_role, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_assign_user_role(TEXT, public.user_role, TEXT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.admin_set_user_active_status(TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_user_active_status(TEXT, BOOLEAN) TO service_role;

-- Safe self-service profile update RPC (enforces permitted fields only)
CREATE OR REPLACE FUNCTION public.update_own_profile(
  p_name TEXT DEFAULT NULL,
  p_contact_phone TEXT DEFAULT NULL,
  p_organization_name TEXT DEFAULT NULL,
  p_position_title TEXT DEFAULT NULL,
  p_avatar_url TEXT DEFAULT NULL
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role public.user_role;
  v_updated public.profiles;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to update profile.';
  END IF;

  v_role := public.current_user_role();
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: Your account does not have an active Coordinator or Buyer role.';
  END IF;

  UPDATE public.profiles
  SET
    name = COALESCE(NULLIF(btrim(p_name), ''), name),
    contact_phone = CASE WHEN p_contact_phone IS NULL THEN contact_phone ELSE NULLIF(btrim(p_contact_phone), '') END,
    organization_name = CASE
      WHEN v_role = 'BUYER'::public.user_role AND p_organization_name IS NOT NULL
      THEN NULLIF(btrim(p_organization_name), '')
      ELSE organization_name
    END,
    position_title = CASE
      WHEN p_position_title IS NOT NULL
      THEN NULLIF(btrim(p_position_title), '')
      ELSE position_title
    END,
    avatar_url = CASE WHEN p_avatar_url IS NULL THEN avatar_url ELSE NULLIF(btrim(p_avatar_url), '') END,
    updated_at = now()
  WHERE id = v_uid
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found for current user.';
  END IF;

  RETURN v_updated;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.update_own_profile(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_own_profile(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- Safe login timestamp recorder (authenticated active roles only)
CREATE OR REPLACE FUNCTION public.record_user_login()
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role public.user_role;
  v_ts TIMESTAMPTZ := now();
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  v_role := public.current_user_role();
  IF v_role IS NULL THEN
    RETURN NULL;
  END IF;

  PERFORM set_config('agricycle.login_timestamp_rpc', 'true', true);

  UPDATE public.profiles
  SET last_login_at = v_ts,
      updated_at = now()
  WHERE id = v_uid;

  RETURN v_ts;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_user_login() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_user_login() TO authenticated, service_role;

-- ============================================================================
-- SECTION 3: Remove Retired Roles (ADMINISTRATOR, LGU) from Active RLS
-- ============================================================================

-- 3.1 Profiles: Users always can read their own profile row (even if retired,
--     so the client can display the retired-portal notice and sign out cleanly).
--     Coordinators may read Coordinator/Buyer profiles for operational attribution.
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
CREATE POLICY "profiles_select" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR (
      public.current_user_role() = 'COORDINATOR'::public.user_role
      AND role IN ('COORDINATOR'::public.user_role, 'BUYER'::public.user_role)
    )
  );

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE TO authenticated
  USING (
    id = auth.uid()
    AND public.current_user_role() IN ('COORDINATOR'::public.user_role, 'BUYER'::public.user_role)
  )
  WITH CHECK (
    id = auth.uid()
    AND public.current_user_role() IN ('COORDINATOR'::public.user_role, 'BUYER'::public.user_role)
  );

-- 3.2 Biomass Records: COORDINATOR (all) or BUYER (eligible validated + own inquired)
DROP POLICY IF EXISTS "records_select_by_role" ON public.biomass_records;
CREATE POLICY "records_select_by_role" ON public.biomass_records
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'COORDINATOR'::public.user_role
    OR (
      public.current_user_role() = 'BUYER'::public.user_role
      AND (
        (
          status = 'VALIDATED'::public.record_status
          AND is_theoretical_estimate = false
          AND COALESCE(external_availability, 'AVAILABLE_TO_OTHERS') <> 'NOT_AVAILABLE'
          AND availability_period_end IS NOT NULL
          AND availability_period_end >= now()
          AND remaining_quantity > 0
        )
        OR EXISTS (
          SELECT 1 FROM public.inquiries inq
          WHERE inq.buyer_user_id = auth.uid()
            AND inq.target_type = 'RECORD'
            AND inq.target_id = biomass_records.id
        )
      )
    )
  );

-- 3.3 Validation Records: COORDINATOR only
DROP POLICY IF EXISTS "validation_records_select_by_role" ON public.validation_records;
CREATE POLICY "validation_records_select_by_role" ON public.validation_records
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'COORDINATOR'::public.user_role
  );

-- 3.4 Aggregation Members: COORDINATOR or BUYER (active eligible listings)
DROP POLICY IF EXISTS "agg_members_select_by_role" ON public.aggregation_members;
CREATE POLICY "agg_members_select_by_role" ON public.aggregation_members
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'COORDINATOR'::public.user_role
    OR (
      public.current_user_role() = 'BUYER'::public.user_role
      AND is_active = true
      AND EXISTS (
        SELECT 1 FROM public.aggregation_groups ag
        WHERE ag.id = aggregation_members.group_id
          AND (
            ag.status = 'ACTIVE'::public.aggregation_status
            OR EXISTS (
              SELECT 1 FROM public.inquiries inq
              WHERE inq.buyer_user_id = auth.uid()
                AND inq.target_type = 'GROUP'
                AND inq.target_id = ag.id
            )
          )
      )
      AND EXISTS (
        SELECT 1 FROM public.biomass_records br
        WHERE br.id = aggregation_members.biomass_record_id
          AND br.status = 'VALIDATED'::public.record_status
          AND br.is_theoretical_estimate = false
          AND COALESCE(br.external_availability, 'AVAILABLE_TO_OTHERS') <> 'NOT_AVAILABLE'
          AND (
            (br.remaining_quantity > 0 AND br.availability_period_end IS NOT NULL AND br.availability_period_end >= now())
            OR EXISTS (
              SELECT 1 FROM public.inquiries inq
              WHERE inq.buyer_user_id = auth.uid()
                AND inq.target_type = 'GROUP'
                AND inq.target_id = aggregation_members.group_id
            )
          )
      )
    )
  );

-- 3.5 Validation Decision RPC: Require explicit Coordinator validation_authority
CREATE OR REPLACE FUNCTION public.submit_validation_decision(
  p_record_id TEXT,
  p_decision public.record_status,
  p_basis TEXT,
  p_notes TEXT
)
RETURNS public.validation_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role public.user_role;
  v_record public.biomass_records;
  v_validation public.validation_records;
  v_user_label TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required to submit a validation decision.';
  END IF;

  v_role := public.current_user_role();
  IF v_role IS DISTINCT FROM 'COORDINATOR' THEN
    RAISE EXCEPTION 'Unauthorized: Only LGU Biomass Coordinators are authorized to validate, return, or reject biomass records.';
  END IF;

  IF NOT public.current_user_has_validation_authority() THEN
    RAISE EXCEPTION 'Unauthorized: Your Coordinator account does not have explicit validation authority.';
  END IF;

  IF p_decision NOT IN ('VALIDATED', 'RETURNED', 'REJECTED', 'UNAVAILABLE', 'STALE') THEN
    RAISE EXCEPTION 'Invalid validation decision: %.', p_decision;
  END IF;

  SELECT * INTO v_record FROM public.biomass_records WHERE id = p_record_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Biomass record % not found.', p_record_id;
  END IF;

  IF v_record.submitter_id = auth.uid() THEN
    RAISE EXCEPTION 'Self-validation denied: You cannot validate, return, or reject a biomass record you submitted.';
  END IF;

  IF p_decision = 'VALIDATED' AND (p_basis IS NULL OR btrim(p_basis) = '') THEN
    RAISE EXCEPTION 'Validation basis is required when approving a record.';
  END IF;

  IF p_decision IN ('RETURNED', 'REJECTED') AND (p_notes IS NULL OR btrim(p_notes) = '') THEN
    RAISE EXCEPTION 'Validation notes are required when returning or rejecting a record.';
  END IF;

  v_user_label := public.current_user_name();

  INSERT INTO public.validation_records (
    biomass_record_id,
    validator_id,
    validator_label,
    decision,
    validation_basis,
    validation_notes,
    validation_date
  ) VALUES (
    p_record_id,
    auth.uid(),
    v_user_label,
    p_decision,
    COALESCE(NULLIF(btrim(p_basis), ''), 'Not provided'),
    COALESCE(NULLIF(btrim(p_notes), ''), 'None'),
    now()
  )
  RETURNING * INTO v_validation;

  PERFORM set_config('agricycle.validation_rpc', 'true', true);

  UPDATE public.biomass_records
  SET status = p_decision,
      validation_date = CASE WHEN p_decision = 'VALIDATED' THEN now() ELSE validation_date END,
      last_updated_date = now()
  WHERE id = p_record_id;

  INSERT INTO public.audit_logs (
    user_id,
    user_label,
    action,
    entity_type,
    entity_id,
    previous_state,
    new_state,
    notes,
    details
  ) VALUES (
    auth.uid(),
    v_user_label,
    CASE
      WHEN p_decision = 'VALIDATED' THEN 'VALIDATE'::public.system_action
      WHEN p_decision = 'RETURNED' THEN 'RETURN'::public.system_action
      WHEN p_decision = 'STALE' THEN 'MARK_STALE'::public.system_action
      WHEN p_decision = 'UNAVAILABLE' THEN 'MARK_UNAVAILABLE'::public.system_action
      ELSE 'REJECT'::public.system_action
    END,
    'ValidationRecord',
    v_validation.id,
    jsonb_build_object('status', v_record.status),
    jsonb_build_object('status', p_decision, 'recordId', p_record_id),
    p_notes,
    'Validation decision (' || p_decision::text || ') recorded for ' || p_record_id
  );

  RETURN v_validation;
END;
$$;

-- 3.6 Update get_public_validated_overview() to also include current_use_quantity
--     and external_availability so shared client eligibility calculations match.
CREATE OR REPLACE FUNCTION public.get_public_validated_overview()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_records JSONB;
  v_sources JSONB;
  v_locations JSONB;
  v_reference_data JSONB;
  v_agg_groups JSONB;
  v_agg_members JSONB;
BEGIN
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'biomass_type_id', r.biomass_type_id,
        'quantity', r.quantity,
        'original_unit', r.original_unit,
        'source_id', r.source_id,
        'location_id', r.location_id,
        'status', r.status,
        'is_theoretical_estimate', r.is_theoretical_estimate,
        'availability_period_start', r.availability_period_start,
        'availability_period_end', r.availability_period_end,
        'current_use', r.current_use,
        'current_use_quantity', r.current_use_quantity,
        'external_availability', r.external_availability,
        'reserved_quantity', r.reserved_quantity,
        'remaining_quantity', r.remaining_quantity,
        'condition', r.condition,
        'condition_note', r.condition_note,
        'storage', r.storage,
        'access_location_notes', r.access_location_notes,
        'created_at', r.created_at,
        'last_updated_date', r.last_updated_date,
        'validation_date', r.validation_date
      )
      ORDER BY r.last_updated_date DESC
    ),
    '[]'::jsonb
  )
  INTO v_records
  FROM public.biomass_records r
  WHERE r.status = 'VALIDATED';

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'name', s.name,
        'type', s.type,
        'location_id', s.location_id,
        'cooperative_id', s.cooperative_id
      )
      ORDER BY s.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_sources
  FROM public.biomass_sources s
  WHERE EXISTS (
    SELECT 1
    FROM public.biomass_records r
    WHERE r.source_id = s.id
      AND r.status = 'VALIDATED'
  );

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'region', l.region,
        'province', l.province,
        'city', l.city,
        'barangay', l.barangay,
        'latitude', l.latitude,
        'longitude', l.longitude,
        'coordinate_precision', l.coordinate_precision
      )
      ORDER BY l.region NULLS LAST, l.province, l.city, l.barangay
    ),
    '[]'::jsonb
  )
  INTO v_locations
  FROM public.locations l
  WHERE EXISTS (
    SELECT 1
    FROM public.biomass_records r
    LEFT JOIN public.biomass_sources s ON s.id = r.source_id
    WHERE r.status = 'VALIDATED'
      AND (r.location_id = l.id OR s.location_id = l.id)
  );

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', ref.id,
        'category', ref.category,
        'code', ref.code,
        'label', ref.label,
        'description', ref.description,
        'is_active', ref.is_active
      )
      ORDER BY ref.category, ref.label
    ),
    '[]'::jsonb
  )
  INTO v_reference_data
  FROM public.reference_data ref;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', g.id,
        'name', g.name,
        'biomass_type_id', g.biomass_type_id,
        'hub_id', g.hub_id,
        'status', g.status,
        'notes', g.notes,
        'created_at', g.created_at,
        'updated_at', g.updated_at
      )
      ORDER BY g.updated_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_agg_groups
  FROM public.aggregation_groups g
  WHERE g.status = 'ACTIVE';

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'group_id', m.group_id,
        'biomass_record_id', m.biomass_record_id,
        'added_at', m.added_at,
        'is_active', m.is_active
      )
      ORDER BY m.added_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_agg_members
  FROM public.aggregation_members m
  INNER JOIN public.aggregation_groups g ON g.id = m.group_id
  INNER JOIN public.biomass_records r ON r.id = m.biomass_record_id
  WHERE m.is_active = true
    AND g.status = 'ACTIVE'
    AND r.status = 'VALIDATED';

  RETURN jsonb_build_object(
    'records', v_records,
    'sources', v_sources,
    'locations', v_locations,
    'referenceData', v_reference_data,
    'aggregationGroups', v_agg_groups,
    'aggregationMembers', v_agg_members
  );
END;
$$;
