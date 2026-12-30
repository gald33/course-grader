"""The later 42052 lessons authored in this repository from their seeds
(lesson 8 on, except lesson 10, which has its own file): no answer key, the
seed's checks and texts kept, the step contract (one goal, explain, act,
check, next), and concepts defined before they are used."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import zipfile
from pathlib import Path

import pytest

from app.lessons import ASSETS_ROOT, ContentError, assets_root, course_plan, load_fixture, load_plan, validate_content

BACKEND = Path(__file__).resolve().parents[2]
REPO = BACKEND.parent
SEEDS = REPO / "content" / "course-42052" / "lessons"
PRIVATE_FIELDS = {"answer", "correct_choice_id", "feedback_he", "correct", "misconceptions", "explanation",
                  "sample_reasoning", "rubric", "instructor_email", "email"}
LESSONS = ["08", "09", "11", "12", "13"]
# Where each term is defined (in bold), by lesson: it may not appear in an earlier step.
TERMS = {
    "08": {"**מסד נתונים**": "persist", "**רשומה**": "persist", "**מזהה**": "persist", "**SQLite**": "persist",
           "**מזהה בקשה**": "validate", "**בעלים**": "ownership", "([[authorization]])": "ownership"},
    "09": {"**בדיקת שימוש**": "observe", "**תצפית**": "observe", "**תיאור תקלה**": "debug", "**שחזור**": "debug",
           "**יומן**": "debug", "**נסיגה**": "iterate"},
    "11": {"**פריסה**": "deploy", "**אירוח**": "deploy", "**אתר סטטי**": "deploy", "**פורט**": "environment",
           "**בדיקת עשן**": "release", "`git revert`": "release"},
    "12": {"**ראיה**": "evidence", "**גיבוי**": "evidence", "**כשל קריטי**": "swap-test",
           "**הזרקת הוראות**": "swap-test", "**תיאור תקלה**": "swap-test"},
    "13": {"**מסירה**": "handover", "**חיזוי:**": "transfer", "**השפעה סיבתית:**": "transfer"},
}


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


def _dump(value) -> str:
    return json.dumps(value, ensure_ascii=False)


@pytest.fixture(params=LESSONS)
def number(request) -> str:
    return request.param


@pytest.fixture
def lesson(number) -> dict:
    return load_fixture(f"42052-lesson-{number}")


@pytest.fixture
def seed(number) -> dict:
    return json.loads((SEEDS / f"lesson-{number}.json").read_text(encoding="utf-8"))


def test_authored_valid_and_without_an_answer_key(number, lesson):
    assert f"lesson-{number}" in course_plan.AUTHORED
    validate_content(lesson, assets_root())  # assets exist with the declared sha256
    assert not PRIVATE_FIELDS & _keys_in(lesson)
    assert all(q["mode"] == "check" for q in lesson["questions"].values())  # nothing revealed before an answer


def test_the_seed_survives(lesson, seed):
    generated = course_plan.seed_to_content(seed, "42052")
    for key, question in generated["questions"].items():
        assert lesson["questions"][key] == question, key
    titles = {s["key"]: s["title"] for s in lesson["steps"]}
    for step in generated["steps"]:
        assert titles[step["key"]] == step["title"]
    text = _dump(lesson)
    assert course_plan.ltr(seed["worked_example_he"]) in text and course_plan.ltr(seed["work_product_he"]) in text


def test_every_step_explains_asks_for_one_action_checks_and_points_on(lesson):
    for step in lesson["steps"]:
        assert step.get("goal") and step["completion"], step["key"]
        sections = [b for b in step["blocks"] if b["type"] == "section"]
        assert sections[0]["label"] == "understand" and "check" in [s["label"] for s in sections], step["key"]
        asked = [b["question"] for b in _all_blocks(step["blocks"]) if b["type"] == "question"]
        required = {r["question"] for r in step["completion"] if r["type"] == "answered"}
        assert set(asked) == required and len(asked) == len(required), step["key"]
        if step["key"] == "wrap-up":
            continue
        assert step.get("next_hint"), step["key"]
        actions = [t for b in _all_blocks(step["blocks"]) if b["type"] == "text" for t in b["body"] if t.startswith("**הפעולה:**")]
        assert len(actions) == 1, step["key"]


def test_terms_are_defined_before_they_are_used(number, lesson):
    keys = [s["key"] for s in lesson["steps"]]
    for term, home in TERMS[number].items():
        shown = [s["key"] for s in lesson["steps"] if term in _dump({k: v for k, v in s.items() if k != "next_hint"})
                 or term.replace("**SQLite**", "**[[SQLite]]**") in _dump(s)]
        assert shown and keys.index(shown[0]) == keys.index(home), (term, shown)


def test_agent_prompts_plan_first_and_no_task_is_sent_to_a_chatbot(lesson):
    for block in _all_blocks([b for s in lesson["steps"] for b in s["blocks"]]):
        if block["type"] == "prompt":
            assert block["text"].startswith("/plan ") and "חכה" in block["text"] and block.get("note"), block["title"]
    assert "צ׳טבוט" not in _dump(lesson) and "https:" not in _dump(lesson)


def test_the_homework_proposal_and_grading_stay_out_of_the_lesson(number, lesson, seed):
    text = _dump(lesson)
    assert load_plan("42052")["lessons"][f"lesson-{number}"]["homework"]["text"] not in text
    assert seed["homework_he"] not in text
    text = text.replace(course_plan.EXIT_CHECK_HELP, "")
    for word in ("מועד הגשה", "משקל", "אחוז"):
        assert word not in text, word


def test_the_right_option_cannot_be_guessed_by_length(lesson, seed):
    seeded = {s["check"]["key"] for s in seed["steps"]}
    longest = set()
    for key, q in lesson["questions"].items():
        if q["type"] == "single_choice" and key not in seeded:
            lengths = [len(re.sub(r"\[\[|\]\]|`", "", o["text"])) for o in q["options"]]
            assert max(lengths) <= 65, key  # no option padded far beyond the others
            longest.add(lengths.index(max(lengths)))
    assert len(longest) >= 2


def test_downloads_are_the_committed_materials(number, lesson):
    for asset in lesson["assets"].values():
        if asset["mime"] == "text/markdown":
            source = REPO / "content" / "course-42052" / "materials" / f"lesson-{number}" / asset["filename"]
            assert source.read_bytes() == (ASSETS_ROOT / asset["path"].lstrip("/")).read_bytes()


def test_the_lesson_9_practice_bug_exists_in_lesson_8s_reference():
    line = 'Number($("quantity").value)'
    assert line in _dump(load_fixture("42052-lesson-09")).replace('\\"', '"')
    with zipfile.ZipFile(REFERENCE_ZIP) as archive:
        assert line in archive.read("bakery-orders-reference/public/app.js").decode("utf-8")


def test_presentation_lessons_invent_no_slot_rubric_or_deadline():
    for slug in ("lesson-12", "lesson-13"):
        text = _dump(load_fixture(f"42052-{slug}"))
        assert "לפי הודעות המרצה" in text and '"peer_review"' in text
        for word in ("נקודות", "דדליין", "2027", "ינואר"):
            assert word not in text, (slug, word)


def test_lesson_8_lets_students_try_where_data_lives_before_using_a_database():
    lesson = load_fixture("42052-lesson-08")
    understand = next(b for b in lesson["steps"][0]["blocks"] if b.get("label") == "understand")
    kinds = [b["type"] for b in understand["blocks"]]
    text = _dump(understand)
    assert text.index("**השרת**") < text.index("storage_lab") < text.index("**מסד נתונים**")
    assert kinds.count("storage_lab") == 1
    # The two proofs rule out the browser, then the server's memory.
    assert "היא הייתה רק בדפדפן" in _dump(lesson["steps"][0]) and "רק בזיכרון של השרת" in _dump(lesson["steps"][0])


def test_lesson_8_offers_several_databases_and_keeps_the_connection_secret():
    step = load_fixture("42052-lesson-08")["steps"][0]
    table = next(b for b in _all_blocks(step["blocks"]) if b["type"] == "table" and len(b["rows"]) == 4)
    names = [r[0].replace("[[", "").replace("]]", "").strip("*") for r in table["rows"]]
    assert names == ["SQLite", "Neon", "Supabase", "Firestore"] and "נבדק ב-23 בדצמבר 2026" in table["caption"]
    text = _dump(step)
    prompt = next(b["text"] for b in _all_blocks(step["blocks"]) if b["type"] == "prompt")
    assert all(name in prompt for name in names) and "אל תבקש אותם בשיחה" in prompt
    assert text.index("**[[SQL]]**") < text.index("**[[Neon]]**") and "**כתובת החיבור**" in text


def test_lesson_8_maps_what_lives_where_and_keeps_secrets_off_github():
    step = load_fixture("42052-lesson-08")["steps"][0]
    where = next(b for b in _all_blocks(step["blocks"]) if b["type"] == "where_map")
    items = {i["id"]: set(i["places"]) for i in where["items"]}
    assert items["key"] == {"folder", "server"}  # never the browser or GitHub
    assert items["order"] == {"database"} and items["uncommitted"] == {"folder"}
    assert "github" not in items["sqlite"]
    broken = load_fixture("42052-lesson-08")
    next(b for b in _all_blocks(broken["steps"][0]["blocks"]) if b["type"] == "where_map")["items"][0]["places"] = ["moon"]
    with pytest.raises(ContentError, match="unknown place"):
        validate_content(broken, assets_root())


def test_the_swap_test_has_consent_and_safety_rules():
    lesson = load_fixture("42052-lesson-12")
    assert [s["key"] for s in lesson["steps"]] == ["evidence", "swap-test", "final-a", "reflect", "wrap-up"]
    text = _dump(next(s for s in lesson["steps"] if s["key"] == "swap-test"))
    for rule in ("רק אם הצוות שלו הסכים", "רק עם נתונים בדויים", "לא שולחים הרבה בקשות", "בלי כלים אוטומטיים",
                 "לא את אתר הקורס", "עוצרים, לא מעתיקים ולא מצלמים", "חוזרים לגרסה ששמרתם"):
        assert rule in text, rule


# --- lesson 8's reference implementation -------------------------------------

REFERENCE_ZIP = ASSETS_ROOT / "lessons" / "lesson-08" / "v1" / "bakery-orders-reference.zip"


def _node_with_sqlite() -> str:
    node = shutil.which("node")
    if node and subprocess.run([node, "-e", "require('node:sqlite')"], capture_output=True).returncode == 0:
        return node
    if os.environ.get("CI"):
        pytest.fail("Node.js 22.13 or later is needed to run lesson 8's check")
    pytest.skip("Node.js with node:sqlite is not installed")


def test_the_lesson_8_zip_is_the_build_of_its_source():
    import importlib.util

    spec = importlib.util.spec_from_file_location("build_lesson_8", BACKEND / "scripts" / "build_lesson_8_reference.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.main(["--check"]) == 0
    with zipfile.ZipFile(REFERENCE_ZIP) as archive:
        names = archive.namelist()
    assert not [n for n in names if re.search(r"/data/|/\.env$|node_modules", n)]


@pytest.mark.parametrize("broken", [None, "owner", "quantity"])
def test_the_lesson_8_check_passes_and_catches_a_removed_rule(tmp_path, broken):
    node = _node_with_sqlite()
    with zipfile.ZipFile(REFERENCE_ZIP) as archive:
        archive.extractall(tmp_path)
    folder = tmp_path / "bakery-orders-reference"
    rules = folder / "src" / "orders.js"
    text = rules.read_text(encoding="utf-8")
    old, new = {None: ("", ""), "owner": ("|| order.owner !== owner", ""),
                "quantity": ("!Number.isInteger(input.quantity) ||", "")}[broken]
    assert old in text
    rules.write_text(text.replace(old, new) if old else text, encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if not k.lower().endswith("_proxy")}
    run = subprocess.run([node, "check.js"], cwd=folder, capture_output=True, text=True, timeout=60, env=env)
    if broken is None:
        assert run.returncode == 0, run.stdout + run.stderr
        assert run.stdout.endswith("10 of 10 checks passed\n")
        assert f"```\n{run.stdout}```" in (folder / "README.md").read_text(encoding="utf-8")
    else:
        assert run.returncode == 1, run.stdout
        first = next(line for line in run.stdout.splitlines() if line.startswith("FAIL"))
        assert first.startswith({"owner": "FAIL access: Michal cannot open", "quantity": "FAIL validate: quantity 1.5"}[broken])
