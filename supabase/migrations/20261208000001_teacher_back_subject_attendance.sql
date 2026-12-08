BEGIN;

CREATE OR REPLACE FUNCTION public.teacher_owns_attendance_record(
  p_student_id UUID,
  p_schedule_id BIGINT,
  p_section_id TEXT
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
    AND p_student_id IS NOT NULL
    AND p_schedule_id IS NOT NULL
    AND p_section_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.profiles teacher
      JOIN public.schedules schedule
        ON schedule.teacher_id = teacher.id
      JOIN public.profiles student
        ON student.id = p_student_id
      WHERE teacher.id = auth.uid()
        AND teacher.role = 'TEACHER'
        AND LOWER(COALESCE(teacher.status, 'active')) NOT IN ('inactive', 'archived', 'deleted')
        AND schedule.id = p_schedule_id
        AND schedule.section_id::TEXT = p_section_id
        AND student.role = 'STUDENT'
        AND (
          student.section_id::TEXT = schedule.section_id::TEXT
          OR EXISTS (
            SELECT 1
            FROM public.student_back_subject_enrollments enrollment
            WHERE enrollment.student_id = student.id
              AND enrollment.section_id::TEXT = schedule.section_id::TEXT
              AND enrollment.subject_id::TEXT = schedule.subject_id::TEXT
          )
        )
        AND LOWER(COALESCE(student.status, 'active')) NOT IN ('inactive', 'archived', 'deleted')
    );
$$;

ALTER FUNCTION public.teacher_owns_attendance_record(UUID, BIGINT, TEXT) OWNER TO postgres;
ALTER FUNCTION public.teacher_owns_attendance_record(UUID, BIGINT, TEXT) SET row_security = off;
ALTER FUNCTION public.teacher_owns_attendance_record(UUID, BIGINT, TEXT)
  SET search_path = pg_catalog, public, auth, pg_temp;

REVOKE ALL ON FUNCTION public.teacher_owns_attendance_record(UUID, BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.teacher_owns_attendance_record(UUID, BIGINT, TEXT) TO authenticated;

COMMIT;
