from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    false,
    text,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Course(Base):
    __tablename__ = "courses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(64), index=True)
    name: Mapped[str] = mapped_column(String(255))
    year: Mapped[int] = mapped_column(Integer)
    semester: Mapped[str] = mapped_column(String(64))
    attendance_threshold: Mapped[float] = mapped_column(Float, default=80.0)
    # Students may create, join and leave teams themselves while this is on.
    teams_open: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    max_team_size: Mapped[int] = mapped_column(Integer, default=7, server_default=text("7"))
    # UTC; after it passes teams lock for students even if teams_open is on.
    teams_deadline: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Archived courses are hidden from the home page; clearing this restores them.
    archived_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Private: loaded with the answer keys (app/services/answer_keys.py), shown
    # to no one but the instructor routes, never in a student payload.
    instructor_email: Mapped[str | None] = mapped_column(String(320), nullable=True)

    enrollments: Mapped[list[Enrollment]] = relationship(back_populates="course", cascade="all, delete-orphan")
    assignments: Mapped[list[Assignment]] = relationship(back_populates="course", cascade="all, delete-orphan")
    submissions: Mapped[list[Submission]] = relationship(back_populates="course", cascade="all, delete-orphan")

    __table_args__ = (UniqueConstraint("code", "year", "semester", name="uq_course_identity"),)


class Student(Base):
    __tablename__ = "students"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    national_id: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(255))
    # Student account (Supabase Auth): the email is the username. Stored
    # lowercase; invited/activated track the invite-to-set-password flow.
    email: Mapped[str | None] = mapped_column(String(320), nullable=True, unique=True, index=True)
    invited_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    account_activated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Supabase Auth user id, set when the instructor creates the account.
    auth_user_id: Mapped[str | None] = mapped_column(String(64), nullable=True)

    enrollments: Mapped[list[Enrollment]] = relationship(back_populates="student", cascade="all, delete-orphan")
    memberships: Mapped[list[SubmissionMember]] = relationship(back_populates="student", cascade="all, delete-orphan")


class Enrollment(Base):
    __tablename__ = "enrollments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    attendance_percent: Mapped[float | None] = mapped_column(Float, nullable=True)
    attendance_exempt: Mapped[bool] = mapped_column(Boolean, default=False)
    # Test student (e.g. the instructor's own student account): uses the site
    # normally but is left out of scores, normalisation, exports and grades.
    is_test: Mapped[bool] = mapped_column(Boolean, default=False)
    # Withdrawn from the course (UTC): kept for history, but out of teams,
    # review obligations and the gradebook.
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Capability token for the student-facing peer-review page (/r/<token>).
    # Generated on demand by the instructor; the only student credential.
    review_token: Mapped[str | None] = mapped_column(String(64), nullable=True, unique=True, index=True)

    course: Mapped[Course] = relationship(back_populates="enrollments")
    student: Mapped[Student] = relationship(back_populates="enrollments")

    __table_args__ = (UniqueConstraint("course_id", "student_id", name="uq_enrollment_course_student"),)


class Assignment(Base):
    __tablename__ = "assignments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    workcode: Mapped[int] = mapped_column(Integer, index=True)
    name: Mapped[str] = mapped_column(String(255))
    assignment_type: Mapped[str] = mapped_column(String(32), index=True)

    course: Mapped[Course] = relationship(back_populates="assignments")
    submissions: Mapped[list[Submission]] = relationship(back_populates="assignment", cascade="all, delete-orphan")

    __table_args__ = (UniqueConstraint("course_id", "workcode", "assignment_type", name="uq_assignment_course_workcode_type"),)


class Submission(Base):
    __tablename__ = "submissions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    assignment_id: Mapped[int] = mapped_column(ForeignKey("assignments.id", ondelete="CASCADE"), index=True)
    group_identifier: Mapped[str] = mapped_column(String(255), index=True)
    originality_score_filename: Mapped[float | None] = mapped_column(Float, nullable=True)
    originality_score_pdf: Mapped[float | None] = mapped_column(Float, nullable=True)
    originality_mismatch: Mapped[bool] = mapped_column(Boolean, default=False)
    notes_private: Mapped[str] = mapped_column(Text, default="")
    feedback_student: Mapped[str] = mapped_column(Text, default="")
    consistency_summary: Mapped[str] = mapped_column(Text, default="")
    consistency_flags_json: Mapped[str] = mapped_column(Text, default="[]")
    missing_report_flag: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    missing_data_flag: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    missing_code_flag: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    manual_grade: Mapped[float | None] = mapped_column(Float, nullable=True)
    project_llm_review_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    code_review_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    pinned_run_id: Mapped[int | None] = mapped_column(ForeignKey("notebook_runs.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    course: Mapped[Course] = relationship(back_populates="submissions")
    assignment: Mapped[Assignment] = relationship(back_populates="submissions")
    members: Mapped[list[SubmissionMember]] = relationship(back_populates="submission", cascade="all, delete-orphan")
    artifacts: Mapped[list[Artifact]] = relationship(back_populates="submission", cascade="all, delete-orphan")
    snapshots: Mapped[list[ColabSnapshot]] = relationship(back_populates="submission", cascade="all, delete-orphan")
    runs: Mapped[list[NotebookRun]] = relationship(
        back_populates="submission",
        cascade="all, delete-orphan",
        foreign_keys="NotebookRun.submission_id",
    )

    __table_args__ = (UniqueConstraint("assignment_id", "group_identifier", name="uq_submission_assignment_group"),)


class SubmissionMember(Base):
    __tablename__ = "submission_members"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("submissions.id", ondelete="CASCADE"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)

    submission: Mapped[Submission] = relationship(back_populates="members")
    student: Mapped[Student] = relationship(back_populates="memberships")

    __table_args__ = (UniqueConstraint("submission_id", "student_id", name="uq_submission_member"),)


class Artifact(Base):
    __tablename__ = "artifacts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    submission_id: Mapped[int | None] = mapped_column(ForeignKey("submissions.id", ondelete="CASCADE"), nullable=True, index=True)
    kind: Mapped[str] = mapped_column(String(64), index=True)
    filename: Mapped[str] = mapped_column(String(255))
    path: Mapped[str] = mapped_column(Text)
    mime_type: Mapped[str] = mapped_column(String(255), default="application/octet-stream")
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    metadata_json: Mapped[str] = mapped_column(Text, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    submission: Mapped[Submission | None] = relationship(back_populates="artifacts")


class ColabSnapshot(Base):
    __tablename__ = "colab_snapshots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("submissions.id", ondelete="CASCADE"), index=True)
    url: Mapped[str] = mapped_column(Text)
    file_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="PENDING")
    content_hash: Mapped[str | None] = mapped_column(String(128), nullable=True)
    fetched_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    artifact_id: Mapped[int | None] = mapped_column(ForeignKey("artifacts.id", ondelete="SET NULL"), nullable=True)
    error_message: Mapped[str] = mapped_column(Text, default="")

    submission: Mapped[Submission] = relationship(back_populates="snapshots")


class NotebookRun(Base):
    __tablename__ = "notebook_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("submissions.id", ondelete="CASCADE"), index=True)
    snapshot_id: Mapped[int] = mapped_column(ForeignKey("colab_snapshots.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(32), default="QUEUED")
    mode: Mapped[str] = mapped_column(String(32), default="snapshot")
    ok_cells: Mapped[int] = mapped_column(Integer, default=0)
    failed_cells: Mapped[int] = mapped_column(Integer, default=0)
    run_ratio: Mapped[float] = mapped_column(Float, default=0.0)
    penalty_multiplier: Mapped[float] = mapped_column(Float, default=0.0)
    error_count: Mapped[int] = mapped_column(Integer, default=0)
    error_summary: Mapped[str] = mapped_column(Text, default="")
    log_artifact_id: Mapped[int | None] = mapped_column(ForeignKey("artifacts.id", ondelete="SET NULL"), nullable=True)
    executed_notebook_artifact_id: Mapped[int | None] = mapped_column(ForeignKey("artifacts.id", ondelete="SET NULL"), nullable=True)
    executed_html_artifact_id: Mapped[int | None] = mapped_column(ForeignKey("artifacts.id", ondelete="SET NULL"), nullable=True)
    is_pinned: Mapped[bool] = mapped_column(Boolean, default=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    submission: Mapped[Submission] = relationship(back_populates="runs", foreign_keys=[submission_id])


class RubricDimensionScore(Base):
    __tablename__ = "rubric_dimension_scores"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("submissions.id", ondelete="CASCADE"), index=True)
    component: Mapped[str] = mapped_column(String(64), index=True)
    dimension_key: Mapped[str] = mapped_column(String(128), index=True)
    raw_score: Mapped[float] = mapped_column(Float)
    adjusted_score: Mapped[float] = mapped_column(Float)
    # True once the grader has touched/approved this score. LLM auto-applied
    # scores start as False; manual dot clicks and explicit ✓ taps both flip
    # this to True.
    approved: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())

    __table_args__ = (UniqueConstraint("submission_id", "component", "dimension_key", name="uq_rubric_component_dim"),)


# ---------------------------------------------------------------------------
# Custom rubrics
#
# An assignment may carry its own rubric: an ordered list of criteria, each
# scored by the LLM against the executed notebook. Without one, the fixed
# code dimensions above grade the assignment as before. Kept as structured
# rows (not free text) so rubrics can later be compared across assignments.
# ---------------------------------------------------------------------------


class AssignmentRubric(Base):
    __tablename__ = "assignment_rubrics"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    assignment_id: Mapped[int] = mapped_column(ForeignKey("assignments.id", ondelete="CASCADE"), unique=True, index=True)
    # The rubric this one was copied from, if any (provenance for later clustering).
    copied_from_rubric_id: Mapped[int | None] = mapped_column(
        ForeignKey("assignment_rubrics.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    criteria: Mapped[list[RubricCriterion]] = relationship(
        back_populates="rubric", cascade="all, delete-orphan", order_by="RubricCriterion.position"
    )


class RubricCriterion(Base):
    __tablename__ = "rubric_criteria"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    rubric_id: Mapped[int] = mapped_column(ForeignKey("assignment_rubrics.id", ondelete="CASCADE"))
    # Order within the rubric. Not unique: a reorder rewrites every position
    # in one transaction, with no constraint to trip over midway.
    position: Mapped[int] = mapped_column(Integer, default=0)
    name: Mapped[str] = mapped_column(String(255))
    # What earns full or partial credit.
    description: Mapped[str] = mapped_column(Text, default="")
    max_points: Mapped[float] = mapped_column(Float)
    # Optional level descriptors: [{"points": float, "description": str}, ...]
    levels_json: Mapped[str] = mapped_column(Text, default="[]")

    rubric: Mapped[AssignmentRubric] = relationship(back_populates="criteria")

    __table_args__ = (Index("ix_rubric_criteria_rubric_position", "rubric_id", "position"),)


class CriterionResult(Base):
    """The autograder's score for one criterion in one run. status is
    "scored", or "not_scored" when the LLM was unavailable or failed."""

    __tablename__ = "criterion_results"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("submissions.id", ondelete="CASCADE"))
    criterion_id: Mapped[int] = mapped_column(ForeignKey("rubric_criteria.id", ondelete="CASCADE"), index=True)
    run_id: Mapped[int | None] = mapped_column(ForeignKey("notebook_runs.id", ondelete="SET NULL"), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(16))
    score: Mapped[float | None] = mapped_column(Float, nullable=True)
    rationale: Mapped[str] = mapped_column(Text, default="")
    model: Mapped[str] = mapped_column(String(128), default="")
    error: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    # The latest result per criterion of a submission.
    __table_args__ = (Index("ix_criterion_results_submission_criterion", "submission_id", "criterion_id"),)


class CriterionOverride(Base):
    """The instructor's score for a criterion. Wins over every run's result."""

    __tablename__ = "criterion_overrides"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("submissions.id", ondelete="CASCADE"), index=True)
    criterion_id: Mapped[int] = mapped_column(ForeignKey("rubric_criteria.id", ondelete="CASCADE"), index=True)
    score: Mapped[float] = mapped_column(Float)
    note: Mapped[str] = mapped_column(Text, default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    __table_args__ = (UniqueConstraint("submission_id", "criterion_id", name="uq_criterion_override"),)


class PresentationScore(Base):
    __tablename__ = "presentation_scores"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    stage: Mapped[str] = mapped_column(String(16), index=True)
    clarity: Mapped[float] = mapped_column(Float, default=0.0)
    complexity: Mapped[float] = mapped_column(Float, default=0.0)
    qa_answers: Mapped[float] = mapped_column(Float, default=0.0)
    elegance: Mapped[float] = mapped_column(Float, default=0.0)
    subjective_impression: Mapped[float] = mapped_column(Float, default=0.0)

    __table_args__ = (UniqueConstraint("course_id", "student_id", "stage", name="uq_presentation_student_stage"),)


class StudentComponentOverride(Base):
    __tablename__ = "student_component_overrides"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    submission_id: Mapped[int | None] = mapped_column(ForeignKey("submissions.id", ondelete="CASCADE"), nullable=True, index=True)
    component: Mapped[str] = mapped_column(String(64), index=True)
    delta: Mapped[float] = mapped_column(Float)
    reason: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class GradeRelease(Base):
    """A gradebook component the instructor has released to students."""

    __tablename__ = "grade_releases"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    component: Mapped[str] = mapped_column(String(32))
    released_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    __table_args__ = (UniqueConstraint("course_id", "component", name="uq_grade_release_component"),)


class CurveRevision(Base):
    __tablename__ = "curve_revisions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    revision_number: Mapped[int] = mapped_column(Integer)
    mapping_json: Mapped[str] = mapped_column(Text)
    note: Mapped[str] = mapped_column(Text, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    __table_args__ = (UniqueConstraint("course_id", "revision_number", name="uq_curve_revision_num"),)


# ---------------------------------------------------------------------------
# Peer review
#
# Teams present once per review round; every student individually reviews the
# other teams' presentations. Reviewer identity is stored (for participation
# tracking and moderation) but never leaves the instructor API.
# ---------------------------------------------------------------------------


class ClassSession(Base):
    __tablename__ = "class_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    number: Mapped[int] = mapped_column(Integer)
    held_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    title: Mapped[str] = mapped_column(String(255), default="")

    __table_args__ = (UniqueConstraint("course_id", "number", name="uq_class_session_number"),)


class Team(Base):
    __tablename__ = "teams"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    project_title: Mapped[str] = mapped_column(String(255), default="")
    # Teammates share this code to join (students can't join a team without it).
    join_code: Mapped[str | None] = mapped_column(String(16), nullable=True, unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    memberships: Mapped[list[TeamMembership]] = relationship(back_populates="team", cascade="all, delete-orphan")

    __table_args__ = (UniqueConstraint("course_id", "name", name="uq_team_course_name"),)


class TeamMembership(Base):
    """Membership history. Moving a student ends the old row instead of
    rewriting it, so past rounds keep the team the student actually had."""

    __tablename__ = "team_memberships"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    team_id: Mapped[int] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    start_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    end_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    team: Mapped[Team] = relationship(back_populates="memberships")
    student: Mapped[Student] = relationship()

    __table_args__ = (
        Index(
            "uq_team_membership_active",
            "course_id",
            "student_id",
            unique=True,
            sqlite_where=text("end_at IS NULL"),
            postgresql_where=text("end_at IS NULL"),
        ),
    )


class PeerRubricVersion(Base):
    """Immutable once frozen. A round pins the version that was current when
    its reviews opened; later edits create a new version instead."""

    __tablename__ = "peer_rubric_versions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(16))  # progress | final
    version: Mapped[int] = mapped_column(Integer)
    criteria_json: Mapped[str] = mapped_column(Text)  # [{key, label, description, weight}]
    scale_json: Mapped[str] = mapped_column(Text)  # [{value, label}]
    prompts_json: Mapped[str] = mapped_column(Text)  # [{key, label, required}]
    instructions: Mapped[str] = mapped_column(Text, default="")
    frozen_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    __table_args__ = (UniqueConstraint("course_id", "kind", "version", name="uq_peer_rubric_version"),)


class ReviewRound(Base):
    __tablename__ = "review_rounds"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    number: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(16))  # progress | final
    title: Mapped[str] = mapped_column(String(255), default="")
    # Regular presentation sessions with capacities: [{"number": 2, "capacity": 4}, ...]
    sessions_json: Mapped[str] = mapped_column(Text, default="[]")
    # draft → scheduling → reviewing → closed (release is tracked by released_at)
    status: Mapped[str] = mapped_column(String(16), default="draft")
    selection_deadline: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    review_deadline: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    rubric_version_id: Mapped[int | None] = mapped_column(ForeignKey("peer_rubric_versions.id"), nullable=True)
    released_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Scoring configuration (per round; one assignment grade per round)
    target_mean: Mapped[float] = mapped_column(Float, default=80.0)
    target_std: Mapped[float] = mapped_column(Float, default=10.0)
    # default | missing | zero: a review a student owed but did not write counts as
    # one at their own average, is left out, or counts as zero (services/peer_scoring.py).
    missing_review_policy: Mapped[str] = mapped_column(String(16), default="default")
    participation_factor: Mapped[bool] = mapped_column(Boolean, default=False)
    llm_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    # Practice rounds never count toward a grade; while reviewing, every
    # presentation in them accepts reviews (no per-session opening).
    counts_toward_grade: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    # The team must give a link to its live site (e.g. the jokes-site homework);
    # reviewers get it up front and missing/broken links are flagged.
    link_required: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    # Gradebook task the round's applied scores feed (hw1 | hw2 | project_code
    # | presentation), and the peer share of that task: T = (1-w)·A + w·P.
    gradebook_task: Mapped[str | None] = mapped_column(String(32), nullable=True)
    peer_weight: Mapped[float] = mapped_column(Float, default=0.3, server_default=text("0.3"))
    # Share of each team score that comes from the AI grader; the class's
    # reviews make up the rest (services/peer_scoring.py, step 3).
    llm_weight: Mapped[float] = mapped_column(Float, default=1 / 3, server_default=text(repr(1 / 3)))
    # Share of each student's round final that comes from the instructor's grade
    # for their team, where one is set (services/peer_scoring.py, step 7).
    instructor_weight: Mapped[float] = mapped_column(Float, default=1 / 3, server_default=text(repr(1 / 3)))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    rubric_version: Mapped[PeerRubricVersion | None] = relationship()
    presentations: Mapped[list[Presentation]] = relationship(back_populates="round", cascade="all, delete-orphan")

    __table_args__ = (UniqueConstraint("course_id", "number", name="uq_review_round_number"),)


class Presentation(Base):
    """One team's presentation in one round. Moving it (postpone, swap,
    override) only changes session_number — the round and every review stay."""

    __tablename__ = "presentations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    round_id: Mapped[int] = mapped_column(ForeignKey("review_rounds.id", ondelete="CASCADE"), index=True)
    team_id: Mapped[int] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"), index=True)
    session_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    original_session_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    assignment_source: Mapped[str] = mapped_column(String(16), default="")  # volunteer | random | instructor
    status: Mapped[str] = mapped_column(String(16), default="scheduled")  # scheduled | postponed
    review_open: Mapped[bool] = mapped_column(Boolean, default=False)
    demo_url: Mapped[str] = mapped_column(Text, default="")
    # Result of the last check of demo_url (services/link_check.py): ok | warning | broken | "".
    link_status: Mapped[str] = mapped_column(String(16), default="")
    link_detail: Mapped[str] = mapped_column(Text, default="")
    link_checked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    materials_text: Mapped[str] = mapped_column(Text, default="")
    slides_artifact_id: Mapped[int | None] = mapped_column(ForeignKey("artifacts.id", ondelete="SET NULL"), nullable=True)
    # The instructor's own grade for this presentation, 0-10; None = not given.
    instructor_grade: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    round: Mapped[ReviewRound] = relationship(back_populates="presentations")
    team: Mapped[Team] = relationship()

    __table_args__ = (UniqueConstraint("round_id", "team_id", name="uq_presentation_round_team"),)


class PresentationMove(Base):
    __tablename__ = "presentation_moves"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    presentation_id: Mapped[int] = mapped_column(ForeignKey("presentations.id", ondelete="CASCADE"), index=True)
    from_session: Mapped[int | None] = mapped_column(Integer, nullable=True)
    to_session: Mapped[int | None] = mapped_column(Integer, nullable=True)
    kind: Mapped[str] = mapped_column(String(16))  # volunteer | random | override | postpone | swap
    actor: Mapped[str] = mapped_column(String(16), default="instructor")  # instructor | student
    reason: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class ReviewRoundRoster(Base):
    """Snapshot of each student's team when the round opened for reviewing.
    Eligibility and the team score a student receives come from here, so later
    team changes don't rewrite past rounds."""

    __tablename__ = "review_round_roster"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    round_id: Mapped[int] = mapped_column(ForeignKey("review_rounds.id", ondelete="CASCADE"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    team_id: Mapped[int | None] = mapped_column(ForeignKey("teams.id", ondelete="SET NULL"), nullable=True)

    __table_args__ = (UniqueConstraint("round_id", "student_id", name="uq_round_roster_student"),)


class ReviewObligation(Base):
    __tablename__ = "review_obligations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    round_id: Mapped[int] = mapped_column(ForeignKey("review_rounds.id", ondelete="CASCADE"), index=True)
    presentation_id: Mapped[int] = mapped_column(ForeignKey("presentations.id", ondelete="CASCADE"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    exempt: Mapped[bool] = mapped_column(Boolean, default=False)
    exempt_reason: Mapped[str] = mapped_column(Text, default="")

    __table_args__ = (UniqueConstraint("presentation_id", "student_id", name="uq_obligation_presentation_student"),)


class PeerReview(Base):
    __tablename__ = "peer_reviews"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    round_id: Mapped[int] = mapped_column(ForeignKey("review_rounds.id", ondelete="CASCADE"), index=True)
    presentation_id: Mapped[int] = mapped_column(ForeignKey("presentations.id", ondelete="CASCADE"), index=True)
    rubric_version_id: Mapped[int] = mapped_column(ForeignKey("peer_rubric_versions.id"))
    reviewer_kind: Mapped[str] = mapped_column(String(16), default="student")  # student | llm
    reviewer_student_id: Mapped[int | None] = mapped_column(
        ForeignKey("students.id", ondelete="CASCADE"), nullable=True, index=True
    )
    reviewer_team_id: Mapped[int | None] = mapped_column(ForeignKey("teams.id", ondelete="SET NULL"), nullable=True)
    scores_json: Mapped[str] = mapped_column(Text, default="{}")
    responses_json: Mapped[str] = mapped_column(Text, default="{}")
    llm_model: Mapped[str | None] = mapped_column(String(64), nullable=True)
    llm_rationale_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Moderation: excluded reviews stay stored but are left out of aggregation.
    excluded: Mapped[bool] = mapped_column(Boolean, default=False)
    exclusion_reason: Mapped[str] = mapped_column(Text, default="")
    excluded_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    __table_args__ = (
        # One review per student per presentation. NULLs are distinct, so the
        # LLM row (no student) is covered by the partial index below instead.
        UniqueConstraint("presentation_id", "reviewer_student_id", name="uq_peer_review_student"),
        Index(
            "uq_peer_review_llm",
            "presentation_id",
            unique=True,
            sqlite_where=text("reviewer_kind = 'llm'"),
            postgresql_where=text("reviewer_kind = 'llm'"),
        ),
        CheckConstraint(
            "(reviewer_kind = 'student' AND reviewer_student_id IS NOT NULL)"
            " OR (reviewer_kind = 'llm' AND reviewer_student_id IS NULL)",
            name="ck_peer_review_reviewer",
        ),
    )


class Job(Base):
    """Background job queue (replaces Celery + Redis). The API inserts rows;
    `python -m app.tasks.worker` claims them with an atomic status update."""

    __tablename__ = "jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128))
    args_json: Mapped[str] = mapped_column(Text, default="[]")
    status: Mapped[str] = mapped_column(String(16), default="queued")  # queued | running | succeeded | failed
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    result_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    error: Mapped[str] = mapped_column(Text, default="")
    worker: Mapped[str] = mapped_column(String(128), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    __table_args__ = (Index("ix_jobs_status_id", "status", "id"),)


# ---------------------------------------------------------------------------
# Guided lessons
#
# A lesson's content lives in versions; a published version is immutable.
# Each student's progress pins the version they started on, and every attempt,
# experiment and commitment records the version it was made against. Attempts
# and commitments are append-only history (a commitment's final result is
# recorded once).
# ---------------------------------------------------------------------------


class Lesson(Base):
    __tablename__ = "lessons"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    slug: Mapped[str] = mapped_column(String(64))
    title: Mapped[str] = mapped_column(String(255))
    position: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(16), default="draft")  # draft | published | archived
    # The published version students start on. No FK: versions reference the
    # lesson, so a FK back would be a cycle.
    active_version_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    colab_url: Mapped[str] = mapped_column(String(1000), default="")
    fixture_key: Mapped[str] = mapped_column(String(64), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    __table_args__ = (UniqueConstraint("course_id", "slug", name="uq_lesson_course_slug"),)


class LessonVersion(Base):
    __tablename__ = "lesson_versions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    lesson_id: Mapped[int] = mapped_column(ForeignKey("lessons.id", ondelete="CASCADE"), index=True)
    number: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16), default="draft")  # draft | published
    content_json: Mapped[str] = mapped_column(Text)
    # sha256 of the canonical JSON (sorted keys, no whitespace).
    content_hash: Mapped[str] = mapped_column(String(64))
    schema_version: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    __table_args__ = (UniqueConstraint("lesson_id", "number", name="uq_lesson_version_number"),)


class LessonProgress(Base):
    __tablename__ = "lesson_progress"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    enrollment_id: Mapped[int] = mapped_column(ForeignKey("enrollments.id", ondelete="CASCADE"), index=True)
    lesson_id: Mapped[int] = mapped_column(ForeignKey("lessons.id", ondelete="CASCADE"))
    version_id: Mapped[int] = mapped_column(ForeignKey("lesson_versions.id"))
    current_step_key: Mapped[str | None] = mapped_column(String(64), nullable=True)
    viewed_json: Mapped[str] = mapped_column(Text, default="[]")
    acks_json: Mapped[str] = mapped_column(Text, default="[]")
    drafts_json: Mapped[str] = mapped_column(Text, default="{}")
    # Bumped by every progress write; a write naming an older revision is stale.
    revision: Mapped[int] = mapped_column(Integer, default=0)
    started_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    __table_args__ = (UniqueConstraint("enrollment_id", "lesson_id", name="uq_lesson_progress_enrollment"),)


class LessonAttempt(Base):
    """One submitted answer or reveal. Append-only: a correction is a new row."""

    __tablename__ = "lesson_attempts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    enrollment_id: Mapped[int] = mapped_column(ForeignKey("enrollments.id", ondelete="CASCADE"), index=True)
    lesson_id: Mapped[int] = mapped_column(ForeignKey("lessons.id", ondelete="CASCADE"))
    version_id: Mapped[int] = mapped_column(ForeignKey("lesson_versions.id"))
    step_key: Mapped[str] = mapped_column(String(64))
    question_key: Mapped[str] = mapped_column(String(64))
    # sha256 of the question as answered, answer key included.
    question_hash: Mapped[str] = mapped_column(String(64))
    request_id: Mapped[str] = mapped_column(String(64))
    # Answers count 1, 2, …; a reveal carries the number of answers before it.
    attempt_number: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(16))  # answer | reveal
    answer_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    correct: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # The student had already answered or revealed this question (and so had
    # seen feedback) before this attempt.
    after_feedback: Mapped[bool] = mapped_column(Boolean, default=False)
    submitted_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    review_flag: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())

    __table_args__ = (
        UniqueConstraint("enrollment_id", "request_id", name="uq_lesson_attempt_request"),
        Index("ix_lesson_attempts_lesson_question", "lesson_id", "question_key"),
    )


class LessonExperiment(Base):
    """A Colab run the student recorded by hand (never fetched or verified)."""

    __tablename__ = "lesson_experiments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    enrollment_id: Mapped[int] = mapped_column(ForeignKey("enrollments.id", ondelete="CASCADE"), index=True)
    lesson_id: Mapped[int] = mapped_column(ForeignKey("lessons.id", ondelete="CASCADE"))
    version_id: Mapped[int] = mapped_column(ForeignKey("lesson_versions.id"))
    run_uuid: Mapped[str] = mapped_column(String(36))
    depth_kind: Mapped[str | None] = mapped_column(String(16), nullable=True)  # limited | unlimited
    depth: Mapped[int | None] = mapped_column(Integer, nullable=True)  # only when limited
    training_examples: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Fractions 0..1.
    train_accuracy: Mapped[float | None] = mapped_column(Float, nullable=True)
    validation_accuracy: Mapped[float | None] = mapped_column(Float, nullable=True)
    baseline_validation: Mapped[float | None] = mapped_column(Float, nullable=True)
    hypothesis: Mapped[str] = mapped_column(Text, default="")
    # The first non-empty hypothesis saved for this run and when; never
    # overwritten, so a prediction rewritten after the results stays visible.
    first_hypothesis: Mapped[str | None] = mapped_column(Text, nullable=True)
    first_hypothesis_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    observation: Mapped[str] = mapped_column(Text, default="")
    explanation: Mapped[str] = mapped_column(Text, default="")
    provenance: Mapped[str] = mapped_column(String(32), default="student_entered")
    revision: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    # Soft delete: the instructor still sees the record.
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    __table_args__ = (UniqueConstraint("enrollment_id", "run_uuid", name="uq_lesson_experiment_run"),)


class LessonCommitment(Base):
    """The settings a student chose before the final test. Never rewritten:
    choosing again adds a row, flagged when a final result was already seen."""

    __tablename__ = "lesson_commitments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    enrollment_id: Mapped[int] = mapped_column(ForeignKey("enrollments.id", ondelete="CASCADE"), index=True)
    lesson_id: Mapped[int] = mapped_column(ForeignKey("lessons.id", ondelete="CASCADE"))
    version_id: Mapped[int] = mapped_column(ForeignKey("lesson_versions.id"))
    request_id: Mapped[str] = mapped_column(String(64))
    run_uuid: Mapped[str | None] = mapped_column(String(36), nullable=True)
    depth_kind: Mapped[str] = mapped_column(String(16))
    depth: Mapped[int | None] = mapped_column(Integer, nullable=True)
    training_examples: Mapped[int] = mapped_column(Integer)
    justification: Mapped[str] = mapped_column(Text)
    committed_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    after_final_seen: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    # Final-test result (fractions 0..1), recorded once.
    final_accuracy: Mapped[float | None] = mapped_column(Float, nullable=True)
    final_precision: Mapped[float | None] = mapped_column(Float, nullable=True)
    final_recall: Mapped[float | None] = mapped_column(Float, nullable=True)
    final_note: Mapped[str] = mapped_column(Text, default="")
    final_recorded_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    __table_args__ = (UniqueConstraint("enrollment_id", "request_id", name="uq_lesson_commitment_request"),)


class LessonAnswerKey(Base):
    """A question's private answer key, kept out of the public repository and
    out of lesson versions: merged into the question on the server for
    checking and feedback (app/services/answer_keys.py). Keyed by the
    lesson's slug, so it applies to every version of that lesson in the
    course; a version that embeds its own key keeps it."""

    __tablename__ = "lesson_answer_keys"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    lesson_slug: Mapped[str] = mapped_column(String(64))
    question_key: Mapped[str] = mapped_column(String(64))
    # The key as the schema's ChoiceAnswerKey / FreeTextAnswerKey JSON.
    answer_json: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(String(16), default="upload")  # upload | script
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("course_id", "lesson_slug", "question_key", name="uq_lesson_answer_key"),
    )


class CoursePlanSession(Base):
    """One session of an imported course plan (app/lessons/course_plan.py):
    its topic, presentation round or final part, the draft lesson that teaches
    it and that lesson's readiness. No dates, rooms or slots: the plan has
    none. reviewed_at and live_verified_at are set by the instructor."""

    __tablename__ = "course_plan_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    plan_code: Mapped[str] = mapped_column(String(64))
    session_number: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(255))
    lesson_slug: Mapped[str] = mapped_column(String(64))
    fixture_key: Mapped[str] = mapped_column(String(64))
    presentation_round: Mapped[int | None] = mapped_column(Integer, nullable=True)
    final_presentation_part: Mapped[int | None] = mapped_column(Integer, nullable=True)
    formal_presentations: Mapped[bool] = mapped_column(Boolean, default=False)
    planned_presenting_teams: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # The plan's entry for the lesson: readiness, homework status, checks.
    details_json: Mapped[str] = mapped_column(Text, default="{}")
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    live_verified_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    imported_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    __table_args__ = (UniqueConstraint("course_id", "session_number", name="uq_course_plan_session"),)


class FeedbackTicket(Base):
    """A report about the site itself — "something's broken", "this is
    confusing", an idea — filed from the Feedback button on any student or
    instructor page (app/services/feedback.py). The record is org-core's
    tickets-core schema (SPEC §17, org_core/tickets/schema.sql), kept in the
    app's own database like every other table: the JSON columns are Text here,
    as everywhere in this schema, and the admin API returns them parsed under
    tickets-core's names (kinds, refs, metadata, deployed_version).

    `source` says who filed (student | instructor: both reach a person);
    `reporter_ref` is the enrollment id, or null when a student sent it
    without their name — and then nothing else that names them is stored."""

    __tablename__ = "feedback_tickets"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    source: Mapped[str] = mapped_column(String(32))
    reporter_ref: Mapped[str | None] = mapped_column(String(64), nullable=True)
    course_id: Mapped[int | None] = mapped_column(ForeignKey("courses.id", ondelete="SET NULL"), nullable=True, index=True)
    feedback_text: Mapped[str] = mapped_column(Text)
    # open | handled | needs_attention | needs_more_info | needs_followup | wontfix | closed
    status: Mapped[str] = mapped_column(String(32), default="open", index=True)
    kinds_json: Mapped[str] = mapped_column(Text, default="[]")  # a set: bug | feature_request | praise | question | unclear
    refs_json: Mapped[str] = mapped_column(Text, default="{}")  # route, lesson, step, assignment, the category picked
    metadata_json: Mapped[str] = mapped_column(Text, default="{}")  # the page context: viewport, browser, language, …
    sentiment_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    deployed_version_json: Mapped[str | None] = mapped_column(Text, nullable=True)  # the build that served the page
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class FeedbackTicketNote(Base):
    """Append-only: what a role or a person concluded about a ticket (tickets-core D4)."""

    __tablename__ = "feedback_ticket_notes"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    ticket_id: Mapped[str] = mapped_column(ForeignKey("feedback_tickets.id", ondelete="CASCADE"))
    author: Mapped[str] = mapped_column(String(128))
    note: Mapped[str] = mapped_column(Text)
    meta_json: Mapped[str] = mapped_column(Text, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    __table_args__ = (Index("ix_feedback_ticket_notes_ticket", "ticket_id", "created_at"),)
