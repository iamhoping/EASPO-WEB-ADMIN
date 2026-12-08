DO $$
DECLARE
  section_id_type TEXT;
BEGIN
  SELECT format_type(attribute.atttypid, attribute.atttypmod)
    INTO section_id_type
  FROM pg_attribute attribute
  JOIN pg_class relation ON relation.oid = attribute.attrelid
  JOIN pg_namespace nsp ON nsp.oid = relation.relnamespace
  WHERE nsp.nspname = 'public'
    AND relation.relname = 'sections'
    AND attribute.attname = 'id'
    AND attribute.attnum > 0
    AND NOT attribute.attisdropped;

  IF section_id_type IS NULL THEN
    RAISE EXCEPTION 'The sections table must exist before back-subject enrollments are created.';
  END IF;

  IF section_id_type NOT IN ('uuid', 'bigint', 'integer') THEN
    RAISE EXCEPTION 'Unsupported sections.id type for back-subject enrollments: %', section_id_type;
  END IF;

  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS public.student_back_subject_enrollments (
      student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
      subject_id BIGINT NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
      section_id %s NOT NULL REFERENCES public.sections(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (student_id, subject_id)
    )',
    section_id_type
  );
END;
$$;

CREATE INDEX IF NOT EXISTS student_back_subject_enrollments_section_idx
  ON public.student_back_subject_enrollments(section_id);

CREATE INDEX IF NOT EXISTS student_back_subject_enrollments_subject_idx
  ON public.student_back_subject_enrollments(subject_id, section_id);

CREATE OR REPLACE FUNCTION public.validate_back_subject_enrollment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  student_role TEXT;
  student_section_id TEXT;
  student_status TEXT;
  section_grade INTEGER;
  subject_grade INTEGER;
BEGIN
  SELECT role, section_id::TEXT, status
    INTO student_role, student_section_id, student_status
  FROM public.profiles
  WHERE id = NEW.student_id;

  IF student_role IS DISTINCT FROM 'STUDENT'
     OR LOWER(COALESCE(student_status, 'active')) IN ('inactive', 'archived', 'deleted') THEN
    RAISE EXCEPTION 'Back subjects can only be assigned to active student profiles.'
      USING ERRCODE = '23514';
  END IF;

  SELECT grade_level INTO section_grade
  FROM public.sections
  WHERE id = NEW.section_id;

  SELECT grade_level INTO subject_grade
  FROM public.subjects
  WHERE id = NEW.subject_id;

  IF section_grade IS NULL OR subject_grade IS NULL OR section_grade <> subject_grade THEN
    RAISE EXCEPTION 'The assigned section grade level must match the subject grade level.'
      USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.schedules schedule
    WHERE schedule.section_id::TEXT = NEW.section_id::TEXT
      AND schedule.subject_id::TEXT = NEW.subject_id::TEXT
  ) THEN
    RAISE EXCEPTION 'The assigned section must have a schedule for this subject.'
      USING ERRCODE = '23514';
  END IF;

  IF student_section_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.schedules schedule
    WHERE schedule.section_id::TEXT = student_section_id
      AND schedule.subject_id::TEXT = NEW.subject_id::TEXT
  ) THEN
    RAISE EXCEPTION 'The student is already enrolled in this subject through their regular section.'
      USING ERRCODE = '23505';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.validate_back_subject_enrollment() OWNER TO postgres;
ALTER FUNCTION public.validate_back_subject_enrollment() SET row_security = off;
ALTER FUNCTION public.validate_back_subject_enrollment() SET search_path = pg_catalog, public, auth, pg_temp;

DROP TRIGGER IF EXISTS student_back_subject_enrollments_validate
  ON public.student_back_subject_enrollments;
CREATE TRIGGER student_back_subject_enrollments_validate
BEFORE INSERT OR UPDATE OF student_id, subject_id, section_id
ON public.student_back_subject_enrollments
FOR EACH ROW
EXECUTE FUNCTION public.validate_back_subject_enrollment();

CREATE OR REPLACE FUNCTION public.validate_back_subject_subject_grade()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.grade_level IS DISTINCT FROM OLD.grade_level AND EXISTS (
    SELECT 1
    FROM public.student_back_subject_enrollments enrollment
    JOIN public.sections assigned_section ON assigned_section.id = enrollment.section_id
    WHERE enrollment.subject_id = NEW.id
      AND assigned_section.grade_level IS DISTINCT FROM NEW.grade_level
  ) THEN
    RAISE EXCEPTION 'A subject grade level cannot change while back-subject enrollments use sections from another grade.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_back_subject_section_grade()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.grade_level IS DISTINCT FROM OLD.grade_level AND EXISTS (
    SELECT 1
    FROM public.student_back_subject_enrollments enrollment
    JOIN public.subjects assigned_subject ON assigned_subject.id = enrollment.subject_id
    WHERE enrollment.section_id = NEW.id
      AND assigned_subject.grade_level IS DISTINCT FROM NEW.grade_level
  ) THEN
    RAISE EXCEPTION 'A section grade level cannot change while back-subject enrollments use it.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.validate_back_subject_subject_grade() OWNER TO postgres;
ALTER FUNCTION public.validate_back_subject_subject_grade() SET row_security = off;
ALTER FUNCTION public.validate_back_subject_subject_grade() SET search_path = pg_catalog, public, auth, pg_temp;
ALTER FUNCTION public.validate_back_subject_section_grade() OWNER TO postgres;
ALTER FUNCTION public.validate_back_subject_section_grade() SET row_security = off;
ALTER FUNCTION public.validate_back_subject_section_grade() SET search_path = pg_catalog, public, auth, pg_temp;

DROP TRIGGER IF EXISTS subjects_validate_back_subject_grade ON public.subjects;
CREATE TRIGGER subjects_validate_back_subject_grade
BEFORE UPDATE OF grade_level ON public.subjects
FOR EACH ROW
EXECUTE FUNCTION public.validate_back_subject_subject_grade();

DROP TRIGGER IF EXISTS sections_validate_back_subject_grade ON public.sections;
CREATE TRIGGER sections_validate_back_subject_grade
BEFORE UPDATE OF grade_level ON public.sections
FOR EACH ROW
EXECUTE FUNCTION public.validate_back_subject_section_grade();

ALTER TABLE public.student_back_subject_enrollments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admins_manage_back_subject_enrollments"
  ON public.student_back_subject_enrollments;
CREATE POLICY "admins_manage_back_subject_enrollments"
  ON public.student_back_subject_enrollments FOR ALL
  USING (public.is_web_admin() OR public.is_school_admin())
  WITH CHECK (public.is_web_admin() OR public.is_school_admin());

DROP POLICY IF EXISTS "students_and_parents_view_back_subject_enrollments"
  ON public.student_back_subject_enrollments;
CREATE POLICY "students_and_parents_view_back_subject_enrollments"
  ON public.student_back_subject_enrollments FOR SELECT
  USING (public.can_view_student_portal_profile(student_id));

DROP POLICY IF EXISTS "teachers_view_assigned_back_subject_enrollments"
  ON public.student_back_subject_enrollments;
CREATE POLICY "teachers_view_assigned_back_subject_enrollments"
  ON public.student_back_subject_enrollments FOR SELECT
  USING (
    public.is_teacher()
    AND EXISTS (
      SELECT 1
      FROM public.schedules schedule
      WHERE schedule.teacher_id = auth.uid()
        AND schedule.section_id::TEXT = student_back_subject_enrollments.section_id::TEXT
        AND schedule.subject_id::TEXT = student_back_subject_enrollments.subject_id::TEXT
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.student_back_subject_enrollments TO authenticated;

DROP POLICY IF EXISTS "teachers_view_assigned_back_subject_students" ON public.profiles;
CREATE POLICY "teachers_view_assigned_back_subject_students"
  ON public.profiles FOR SELECT
  USING (
    public.is_teacher()
    AND role = 'STUDENT'
    AND EXISTS (
      SELECT 1
      FROM public.student_back_subject_enrollments enrollment
      JOIN public.schedules schedule
        ON schedule.section_id::TEXT = enrollment.section_id::TEXT
       AND schedule.subject_id::TEXT = enrollment.subject_id::TEXT
      WHERE enrollment.student_id = profiles.id
        AND schedule.teacher_id = auth.uid()
    )
  );

CREATE OR REPLACE FUNCTION public.can_view_student_portal_section(student_section_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles student
    WHERE student.role = 'STUDENT'
      AND public.can_view_student_portal_profile(student.id)
      AND (
        student.section_id::TEXT = student_section_id::TEXT
        OR EXISTS (
          SELECT 1
          FROM public.student_back_subject_enrollments enrollment
          WHERE enrollment.student_id = student.id
            AND enrollment.section_id::TEXT = student_section_id::TEXT
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_student_portal_section(student_section_id BIGINT)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles student
    WHERE student.role = 'STUDENT'
      AND public.can_view_student_portal_profile(student.id)
      AND (
        student.section_id::TEXT = student_section_id::TEXT
        OR EXISTS (
          SELECT 1
          FROM public.student_back_subject_enrollments enrollment
          WHERE enrollment.student_id = student.id
            AND enrollment.section_id::TEXT = student_section_id::TEXT
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_student_portal_schedule(p_schedule_id TEXT)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.schedules schedule
    JOIN public.profiles student
      ON student.role = 'STUDENT'
     AND public.can_view_student_portal_profile(student.id)
    WHERE schedule.id::TEXT = p_schedule_id
      AND (
        schedule.section_id::TEXT = student.section_id::TEXT
        OR EXISTS (
          SELECT 1
          FROM public.student_back_subject_enrollments enrollment
          WHERE enrollment.student_id = student.id
            AND enrollment.section_id::TEXT = schedule.section_id::TEXT
            AND enrollment.subject_id::TEXT = schedule.subject_id::TEXT
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_student_portal_subject(portal_subject_id BIGINT)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles student
    WHERE student.role = 'STUDENT'
      AND public.can_view_student_portal_profile(student.id)
      AND (
        EXISTS (
          SELECT 1
          FROM public.schedules schedule
          WHERE schedule.section_id::TEXT = student.section_id::TEXT
            AND schedule.subject_id::TEXT = portal_subject_id::TEXT
        )
        OR EXISTS (
          SELECT 1
          FROM public.student_back_subject_enrollments enrollment
          WHERE enrollment.student_id = student.id
            AND enrollment.subject_id = portal_subject_id
        )
      )
  );
$$;

ALTER FUNCTION public.can_view_student_portal_section(UUID) OWNER TO postgres;
ALTER FUNCTION public.can_view_student_portal_section(UUID) SET row_security = off;
ALTER FUNCTION public.can_view_student_portal_section(UUID) SET search_path = pg_catalog, public, auth, pg_temp;
ALTER FUNCTION public.can_view_student_portal_section(BIGINT) OWNER TO postgres;
ALTER FUNCTION public.can_view_student_portal_section(BIGINT) SET row_security = off;
ALTER FUNCTION public.can_view_student_portal_section(BIGINT) SET search_path = pg_catalog, public, auth, pg_temp;
ALTER FUNCTION public.can_view_student_portal_schedule(TEXT) OWNER TO postgres;
ALTER FUNCTION public.can_view_student_portal_schedule(TEXT) SET row_security = off;
ALTER FUNCTION public.can_view_student_portal_schedule(TEXT) SET search_path = pg_catalog, public, auth, pg_temp;
ALTER FUNCTION public.can_view_student_portal_subject(BIGINT) OWNER TO postgres;
ALTER FUNCTION public.can_view_student_portal_subject(BIGINT) SET row_security = off;
ALTER FUNCTION public.can_view_student_portal_subject(BIGINT) SET search_path = pg_catalog, public, auth, pg_temp;

REVOKE ALL ON FUNCTION public.can_view_student_portal_section(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_view_student_portal_section(BIGINT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_view_student_portal_schedule(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_view_student_portal_subject(BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_student_portal_section(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_student_portal_section(BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_student_portal_schedule(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_student_portal_subject(BIGINT) TO authenticated;

DROP POLICY IF EXISTS "student_parent_view_permitted_schedules" ON public.schedules;
CREATE POLICY "student_parent_view_permitted_schedules"
  ON public.schedules FOR SELECT
  USING (public.can_view_student_portal_schedule(id::TEXT));

DROP POLICY IF EXISTS "student_parent_view_permitted_subjects" ON public.subjects;
CREATE POLICY "student_parent_view_permitted_subjects"
  ON public.subjects FOR SELECT
  USING (public.can_view_student_portal_subject(id));

CREATE OR REPLACE FUNCTION public.get_student_portal_teacher_names(p_student_id UUID)
RETURNS TABLE(id UUID, name TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.can_view_student_portal_profile(p_student_id) THEN
    RAISE EXCEPTION 'Not authorized to view these class teachers.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT DISTINCT teacher.id, teacher.name
  FROM public.profiles student
  JOIN public.schedules schedule
    ON schedule.section_id::TEXT = student.section_id::TEXT
    OR EXISTS (
      SELECT 1
      FROM public.student_back_subject_enrollments enrollment
      WHERE enrollment.student_id = student.id
        AND enrollment.section_id::TEXT = schedule.section_id::TEXT
        AND enrollment.subject_id::TEXT = schedule.subject_id::TEXT
    )
  JOIN public.profiles teacher
    ON teacher.id = schedule.teacher_id
   AND teacher.role = 'TEACHER'
  WHERE student.id = p_student_id
    AND student.role = 'STUDENT'
  ORDER BY teacher.id, teacher.name;
END;
$$;

ALTER FUNCTION public.get_student_portal_teacher_names(UUID) OWNER TO postgres;
ALTER FUNCTION public.get_student_portal_teacher_names(UUID) SET row_security = off;
ALTER FUNCTION public.get_student_portal_teacher_names(UUID) SET search_path = pg_catalog, public, auth, pg_temp;
REVOKE ALL ON FUNCTION public.get_student_portal_teacher_names(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_student_portal_teacher_names(UUID) TO authenticated;
