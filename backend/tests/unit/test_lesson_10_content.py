"""Lesson 10 of the 42052 plan ("security, privacy, ethics and costs"),
authored in this repository from its seed after the operator's decisions of
2026-12-02: one balanced lesson (ethics + product security), a bias probe in a
chatbot, an in-browser security lab (a labelled simulation), privacy law at the
level of principles only, and nothing to hand in.

Checked here: the lesson validates; the bias-table download matches its
sha256 and source; the seed's checks and worked example survive verbatim; no
answer key is committed; every security-lab scenario is a breach without its
defense and blocked with it; the only chatbot task is the bias probe, whose
purpose is stated; concepts are defined before they are used; the privacy step
names its sources and says it is not legal advice; the homework text stays out
of the lesson.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest

from app.lessons import ASSETS_ROOT, assets_root, course_plan, load_fixture, load_plan, validate_content

BACKEND = Path(__file__).resolve().parents[2]
REPO = BACKEND.parent
SEED = REPO / "content" / "course-42052" / "lessons" / "lesson-10.json"
MATERIALS = REPO / "content" / "course-42052" / "materials" / "lesson-10"
SERVED = ASSETS_ROOT / "lessons" / "lesson-10" / "v1"

PRIVATE_FIELDS = {"answer", "correct_choice_id", "feedback_he", "correct", "correct_options", "misconceptions",
                  "explanation", "sample_reasoning", "rubric", "instructor_email", "email"}


def _keys_in(value) -> set[str]:
    if isinstance(value, dict):
        return set(value) | {k for v in value.values() for k in _keys_in(v)}
    if isinstance(value, list):
        return {k for v in value for k in _keys_in(v)}
    return set()


def _all_blocks(blocks):
    for block in blocks:
        yield block
        yield from _all_blocks(block.get("blocks", []))


def _step(lesson: dict, key: str) -> dict:
    return next(s for s in lesson["steps"] if s["key"] == key)


def _dump(value) -> str:
    return json.dumps(value, ensure_ascii=False)


@pytest.fixture(scope="module")
def lesson() -> dict:
    return load_fixture("42052-lesson-10")


@pytest.fixture(scope="module")
def seed() -> dict:
    return json.loads(SEED.read_text(encoding="utf-8"))


def test_lesson_10_is_authored_valid_and_its_download_matches(lesson):
    assert "lesson-10" in course_plan.AUTHORED
    content = validate_content(lesson, assets_root())
    assert [s.key for s in content.steps] == ["frame", "bias", "responsibility", "attacks", "privacy", "wrap-up"]
    spec = lesson["assets"]["bias_table"]
    served = SERVED / "bias-probe-table.md"
    assert spec["path"] == "/lessons/lesson-10/v1/bias-probe-table.md"
    assert hashlib.sha256(served.read_bytes()).hexdigest() == spec["sha256"]
    assert served.read_bytes() == (MATERIALS / "bias-probe-table.md").read_bytes()


def test_seed_checks_and_worked_example_survive_verbatim(lesson, seed):
    for step in seed["steps"]:
        check = step["check"]
        q = lesson["questions"][check["key"]]
        assert q["prompt"] == check["prompt_he"]
        assert [(o["id"], o["text"]) for o in q["options"]] == [(c["id"], c["text_he"]) for c in check["choices"]]
    assert seed["worked_example_he"] in _dump(_step(lesson, "wrap-up"))
    assert lesson["questions"]["lesson-10-exit"]["prompt"] == seed["exit_check_he"]


def test_no_answer_key_or_feedback_is_committed(lesson):
    assert not (_keys_in(lesson) & PRIVATE_FIELDS)
    assert all(q["type"] in ("single_choice", "free_text") for q in lesson["questions"].values())


def test_every_step_has_a_goal_an_explanation_one_action_and_a_check(lesson):
    for step in lesson["steps"]:
        assert step.get("goal"), step["key"]
        if step["key"] == "wrap-up":
            continue
        labels = [b.get("label") for b in step["blocks"] if b["type"] == "section"]
        assert labels.count("understand") == 1 and labels.count("try") == 1, step["key"]
        assert step.get("next_hint"), step["key"]
        tries = [b for b in step["blocks"] if b.get("label") == "try"]
        assert _dump(tries).count("**הפעולה:**") == 1, step["key"]


def test_security_lab_scenarios_breach_without_and_block_with_the_defense(lesson):
    labs = [b for b in _all_blocks(_step(lesson, "attacks")["blocks"]) if b["type"] == "security_lab"]
    assert len(labs) == 1
    lab = labs[0]
    assert [s["id"] for s in lab["scenarios"]] == ["injection", "secret", "cost"]
    for s in lab["scenarios"]:
        assert s["undefended"]["verdict"] == "breach" and s["defended"]["verdict"] == "blocked"
        assert s["why"]
    assert lab["done_ack"] in [r.get("key") for r in _step(lesson, "attacks")["completion"]]


def test_the_only_chatbot_task_is_the_bias_probe_with_its_purpose_stated(lesson):
    prompts = [(s["key"], b) for s in lesson["steps"] for b in _all_blocks(s["blocks"]) if b["type"] == "prompt"]
    assert [k for k, _ in prompts] == ["bias"]
    assert "הצ׳טבוט הוא **מה שנבדק**" in _dump(_step(lesson, "bias"))
    assert "בדויים" in prompts[0][1]["note"]


def test_concepts_are_defined_before_they_are_used(lesson):
    text = [_dump(s) for s in lesson["steps"]]
    order = [s["key"] for s in lesson["steps"]]

    def first(term: str) -> int:
        return next(i for i, t in enumerate(text) if term in t)

    assert first("prompt injection") == order.index("attacks") == first("**הזרקת הוראות**")
    assert first("**הטיה**") == order.index("bias")
    assert first("שונות אקראית") == order.index("bias")
    assert first("**מידע אישי**") <= first("מידע אישי")


def test_privacy_step_names_its_sources_and_is_not_legal_advice(lesson):
    privacy = _dump(_step(lesson, "privacy"))
    assert "eur-lex.europa.eu/eli/reg/2016/679/oj" in privacy and "gdpr-info.eu/art-5-gdpr" in privacy and "ב-23 בדצמבר 2026" in privacy
    assert "חוק הגנת הפרטיות" in privacy
    assert "זה לא ייעוץ משפטי" in privacy


def test_nothing_to_hand_in(lesson):
    plan = load_plan("42052")["lessons"]["lesson-10"]
    assert plan["homework"]["text"].startswith("אין הגשה")
    assert plan["homework"]["text"] not in _dump(lesson)
    assert "הגשה" not in _dump(_step(lesson, "wrap-up"))
