from __future__ import annotations

import math

import pytest

from app.services.peer_scoring import (
    LLM_REVIEWER,
    REVIEW_BONUS,
    Obligation,
    RoundInputs,
    ScoredReview,
    compute_round,
    reviewer_shares,
    team_scores,
    weighted_total,
)

CRITERIA = [
    {"key": "a", "weight": 1.0},
    {"key": "b", "weight": 3.0},
]


def _rev(student: int | None, pres: int, a: int, b: int | None = None) -> ScoredReview:
    return ScoredReview(
        reviewer=LLM_REVIEWER if student is None else f"s:{student}",
        student_id=student,
        presentation_id=pres,
        scores={"a": a, "b": a if b is None else b},
    )


def test_weighted_total_normalises_by_sum_of_weights():
    assert weighted_total({"a": 1, "b": 5}, CRITERIA) == pytest.approx((1 * 1 + 3 * 5) / 4)
    assert weighted_total({"a": 3}, CRITERIA) is None  # incomplete review has no total


def test_each_reviewer_shares_sum_to_one():
    shares = reviewer_shares([_rev(1, 10, 2), _rev(1, 11, 4), _rev(2, 10, 5)], CRITERIA)
    assert shares["s:1"] == pytest.approx({10: 2 / 6, 11: 4 / 6})
    assert shares["s:2"] == pytest.approx({10: 1.0})


def test_zero_policy_is_the_literal_share_of_mass():
    shares = {"r1": {1: 0.6, 2: 0.4}, "r2": {1: 0.5, 2: 0.5}}
    t = team_scores(shares, [1, 2], policy="zero")
    assert t[1] == pytest.approx(0.55)
    assert t[2] == pytest.approx(0.45)


def test_policies_agree_under_full_symmetric_coverage():
    shares = {"r1": {1: 0.6, 2: 0.4}, "r2": {1: 0.5, 2: 0.5}, "r3": {1: 0.2, 2: 0.8}}
    zero = team_scores(shares, [1, 2], policy="zero")
    missing = team_scores(shares, [1, 2], policy="missing")
    assert zero == pytest.approx(missing)


def test_missing_policy_does_not_treat_a_missing_review_as_zero():
    # Every reviewer rates presentations 1 and 2 the same; presentation 2 gets
    # one reviewer fewer (absence, larger team). Under "missing" both teams end
    # up equal; under the literal "zero" policy team 2 is penalised.
    shares = {
        "r1": {1: 0.5, 2: 0.5},
        "r2": {1: 0.5, 2: 0.5},
        "r3": {1: 1.0},
    }
    missing = team_scores(shares, [1, 2], policy="missing")
    zero = team_scores(shares, [1, 2], policy="zero")
    assert missing[1] == pytest.approx(missing[2])
    assert zero[2] < zero[1]


def test_presentation_without_valid_reviews_is_not_yet_scored():
    shares = {"r1": {1: 0.5, 2: 0.5}}
    t = team_scores(shares, [1, 2, 3])
    assert t[3] is None
    assert t[1] + t[2] == pytest.approx(1.0)


def _class_inputs(**overrides) -> RoundInputs:
    # Teams 100, 200, 300 present as presentations 1, 2, 3. Two students per
    # team; each reviews the other two teams.
    roster = {11: 100, 12: 100, 21: 200, 22: 200, 31: 300, 32: 300}
    presentations = {1: 100, 2: 200, 3: 300}
    team_of_pres = {1: 100, 2: 200, 3: 300}
    obligations = [
        Obligation(s, p, False) for s, team in roster.items() for p in presentations if team_of_pres[p] != team
    ]
    reviews = [
        _rev(11, 2, 5), _rev(11, 3, 3),
        _rev(12, 2, 4), _rev(12, 3, 2),
        _rev(21, 1, 4), _rev(21, 3, 2),
        _rev(22, 1, 5), _rev(22, 3, 3),
        _rev(31, 1, 3), _rev(31, 2, 5),
        _rev(32, 1, 4), _rev(32, 2, 4),
    ]
    base = dict(
        criteria=CRITERIA,
        presentations=presentations,
        roster=roster,
        reviews=reviews,
        obligations=obligations,
        target_mean=80.0,
        target_std=10.0,
    )
    base.update(overrides)
    return RoundInputs(**base)


def test_review_score_is_dot_product_of_team_scores_and_own_shares():
    inputs = _class_inputs()
    result = compute_round(inputs)
    t = {team.presentation_id: team.share for team in result.teams}
    shares = reviewer_shares(inputs.reviews, CRITERIA)
    s11 = next(s for s in result.students if s.student_id == 11)
    expected = t[2] * shares["s:11"][2] + t[3] * shares["s:11"][3]
    assert s11.review_score == pytest.approx(expected)
    assert s11.participation_rate == 1.0
    assert s11.team_share == pytest.approx(t[1])
    assert sum(team.share for team in result.teams) == pytest.approx(1.0)


def test_raw_scores_sum_to_one_and_normalised_scores_hit_target_distribution():
    result = compute_round(_class_inputs())
    raws = [s.raw for s in result.students]
    assert sum(raws) == pytest.approx(1.0)
    finals = [s.normalized for s in result.students]
    mean = sum(finals) / len(finals)
    std = math.sqrt(sum((f - mean) ** 2 for f in finals) / len(finals))
    assert mean == pytest.approx(80.0)
    assert std == pytest.approx(10.0)


def test_bonus_is_added_after_normalisation():
    result = compute_round(_class_inputs(bonuses={11: 5.0}))
    s11 = next(s for s in result.students if s.student_id == 11)
    assert s11.final == pytest.approx(s11.normalized + 5.0)


def test_missing_reviews_lower_only_the_reviewer_and_never_zero_the_team():
    inputs = _class_inputs()
    # Student 12 submits nothing.
    inputs.reviews = [r for r in inputs.reviews if r.student_id != 12]
    result = compute_round(inputs)
    s12 = next(s for s in result.students if s.student_id == 12)
    assert s12.completed == 0 and s12.expected == 2
    assert s12.review_score == 0.0 and "no_reviews" in s12.flags
    assert s12.normalized == min(s.normalized for s in result.students)
    # Teams 2 and 3 lost a reviewer but are still scored from the reviews they got.
    assert all(team.share is not None for team in result.teams)


def test_participation_factor_scales_review_score_and_exemptions_reduce_expected():
    inputs = _class_inputs()
    inputs.reviews = [r for r in inputs.reviews if not (r.student_id == 11 and r.presentation_id == 3)]
    with_factor = compute_round(inputs)
    s11 = next(s for s in with_factor.students if s.student_id == 11)
    assert s11.participation_rate == pytest.approx(0.5)
    assert s11.adjusted_review_score == pytest.approx(s11.review_score * 0.5)

    inputs.obligations = [
        Obligation(o.student_id, o.presentation_id, o.student_id == 11 and o.presentation_id == 3)
        for o in inputs.obligations
    ]
    exempted = compute_round(inputs)
    s11 = next(s for s in exempted.students if s.student_id == 11)
    assert (s11.expected, s11.completed, s11.exempt) == (1, 1, 1)
    assert s11.participation_rate == 1.0


def test_fully_exempt_student_without_reviews_gets_class_average_review_score():
    inputs = _class_inputs()
    inputs.reviews = [r for r in inputs.reviews if r.student_id != 12]
    inputs.obligations = [Obligation(o.student_id, o.presentation_id, o.student_id == 12) for o in inputs.obligations]
    result = compute_round(inputs)
    s12 = next(s for s in result.students if s.student_id == 12)
    others = [s.adjusted_review_score for s in result.students if s.student_id != 12]
    assert "imputed_review_score" in s12.flags
    assert s12.adjusted_review_score == pytest.approx(sum(others) / len(others))
    assert s12.normalized is not None


def _with_llm(llm_totals: dict[int, int], **overrides) -> RoundInputs:
    """The class round plus an AI review of each presentation in llm_totals."""
    inputs = _class_inputs(**overrides)
    inputs.reviews = inputs.reviews + [_rev(None, p, total) for p, total in llm_totals.items()]
    return inputs


def _shares(result) -> dict[int, float | None]:
    return {t.presentation_id: t.share for t in result.teams}


def test_llm_is_a_third_of_each_team_score_and_has_no_student_score():
    class_only = _shares(compute_round(_class_inputs()))
    result = compute_round(_with_llm({1: 5, 2: 1, 3: 4}))
    llm = {1: 5 / 10, 2: 1 / 10, 3: 4 / 10}
    for team in result.teams:
        p = team.presentation_id
        assert team.share == pytest.approx(2 / 3 * class_only[p] + 1 / 3 * llm[p])
        assert team.llm_relative == pytest.approx(llm[p] * 3)
        assert team.class_relative == pytest.approx(class_only[p] * 3)
        assert team.valid_reviews == 5  # 4 students + the AI
    assert {s.student_id for s in result.students} == set(_class_inputs().roster)


def test_llm_weight_zero_leaves_the_class_view_alone():
    class_only = compute_round(_class_inputs())
    ignored = compute_round(_with_llm({1: 5, 2: 1, 3: 4}, llm_weight=0.0))
    assert list(_shares(ignored).values()) == pytest.approx(list(_shares(class_only).values()))
    assert [s.final for s in ignored.students] == pytest.approx([s.final for s in class_only.students])


def test_team_the_llm_did_not_review_keeps_the_class_view():
    class_only = _shares(compute_round(_class_inputs()))
    t = _shares(compute_round(_with_llm({1: 5, 2: 1})))
    assert t[3] == pytest.approx(class_only[3])
    assert sum(t.values()) == pytest.approx(1.0)
    # On the two teams it reviewed, the AI only moves mass from team 2 to team 1.
    assert t[1] > class_only[1] and t[2] < class_only[2]
    assert t[1] + t[2] == pytest.approx(class_only[1] + class_only[2])


def test_llm_alone_does_not_score_a_team():
    inputs = _with_llm({1: 5, 2: 1, 3: 4})
    inputs.reviews = [r for r in inputs.reviews if r.student_id is None or r.presentation_id != 3]
    result = compute_round(inputs)
    team3 = next(t for t in result.teams if t.presentation_id == 3)
    assert team3.share is None and team3.class_relative is None
    assert team3.llm_relative is not None  # the instructor still sees the AI's view
    assert {s.student_id for s in result.students if "team_not_scored" in s.flags} == {31, 32}


def test_llm_anchors_review_scores_toward_reviewers_who_agree_with_it():
    # Student 31 rated team 2 above team 1; student 32 rated them level. An AI
    # that rates team 1 far above team 2 widens 32's lead over 31.
    def lead(result) -> float:
        r = {s.student_id: s.review_score for s in result.students}
        return r[32] - r[31]

    assert lead(compute_round(_with_llm({1: 5, 2: 1, 3: 3}))) > lead(compute_round(_class_inputs()))


def test_student_without_team_or_unscored_team_is_flagged_not_scored():
    inputs = _class_inputs()
    inputs.roster = {**inputs.roster, 41: None}
    result = compute_round(inputs)
    s41 = next(s for s in result.students if s.student_id == 41)
    assert s41.normalized is None and "no_team" in s41.flags


def test_instructor_grade_is_an_absolute_share_of_each_final():
    plain = {s.student_id: s for s in compute_round(_class_inputs(bonuses={11: 2.0})).students}
    # The instructor grades teams 100 and 200 (presentations 1 and 2), not 300.
    graded = compute_round(_class_inputs(bonuses={11: 2.0}, instructor_grades={1: 10, 2: 7.5}))
    for s in graded.students:
        before = plain[s.student_id]
        assert s.normalized == pytest.approx(before.normalized)  # the class's result itself is untouched
        g = {100: 100.0, 200: 75.0}.get(s.team_id)
        assert s.instructor == g
        expected = before.normalized if g is None else 2 / 3 * before.normalized + 1 / 3 * g
        assert s.final == pytest.approx(expected + s.bonus)


def test_the_same_instructor_grade_for_every_team_still_lifts_everyone():
    plain = {s.student_id: s.final for s in compute_round(_class_inputs()).students}
    for s in compute_round(_class_inputs(instructor_grades={1: 10, 2: 10, 3: 10})).students:
        assert s.final > plain[s.student_id]


def test_instructor_weight_zero_and_unscored_students():
    plain = {s.student_id: s.final for s in compute_round(_class_inputs()).students}
    off = compute_round(_class_inputs(instructor_grades={1: 0, 2: 10}, instructor_weight=0.0))
    assert {s.student_id: s.final for s in off.students} == pytest.approx(plain)
    inputs = _class_inputs(instructor_grades={3: 10})
    inputs.reviews = [r for r in inputs.reviews if r.presentation_id != 3]
    team3 = [s for s in compute_round(inputs).students if s.team_id == 300]
    assert all(s.final is None and "team_not_scored" in s.flags for s in team3)


def test_default_policy_fills_unwritten_reviews_neutrally():
    # Student 12 writes nothing; 11 reviews only presentation 2 (skips 3).
    inputs = _class_inputs(missing_review_policy="default", participation_factor=False)
    inputs.reviews = [r for r in inputs.reviews if r.student_id != 12 and not (r.student_id == 11 and r.presentation_id == 3)]
    owed = {f"s:{sid}": {o.presentation_id for o in inputs.obligations if o.student_id == sid} for sid in inputs.roster}
    shares = reviewer_shares(inputs.reviews, CRITERIA, owed)
    assert shares["s:12"] == pytest.approx({2: 0.5, 3: 0.5})  # the same grade for every team
    assert shares["s:11"] == pytest.approx({2: 0.5, 3: 0.5})  # the skipped team at their own average
    assert shares["s:21"] == pytest.approx(reviewer_shares(inputs.reviews, CRITERIA)["s:21"])  # complete: untouched

    result = compute_round(inputs)
    by_id = {s.student_id: s for s in result.students}
    assert all(s.final is not None for s in result.students)
    assert by_id[12].review_score > 0 and by_id[12].flags == ["default_reviews"]
    assert by_id[12].completed == 0 and by_id[11].completed == 1  # defaults never count as done
    # Same team, same (flat) grades, but student 11 really reviewed presentation 2.
    share = next(t.share for t in result.teams if t.presentation_id == 2)
    assert by_id[11].review_score == pytest.approx(by_id[12].review_score + REVIEW_BONUS * share * 0.5)
    assert by_id[12].final < by_id[11].final
    assert sum(t.share for t in result.teams) == pytest.approx(1.0)
    # The completion factor still sees the gap when the instructor turns it on.
    strict = _class_inputs(missing_review_policy="default", participation_factor=True)
    strict.reviews = inputs.reviews
    assert next(s for s in compute_round(strict).students if s.student_id == 12).adjusted_review_score == 0


def test_default_policy_scores_an_unreviewed_team_as_average_and_changes_nothing_when_complete():
    complete = compute_round(_class_inputs())
    same = compute_round(_class_inputs(missing_review_policy="default"))
    assert [s.final for s in same.students] == pytest.approx([s.final for s in complete.students])
    inputs = _class_inputs(missing_review_policy="default")
    inputs.reviews = [r for r in inputs.reviews if r.presentation_id != 3]
    team3 = next(t for t in compute_round(inputs).teams if t.presentation_id == 3)
    assert team3.valid_reviews == 0 and team3.relative == pytest.approx(1.0)


def test_each_team_really_reviewed_adds_ten_percent_of_what_it_gave_the_student():
    inputs = _class_inputs(missing_review_policy="default")
    inputs.reviews = [r for r in inputs.reviews if (r.student_id, r.presentation_id) != (11, 3)]
    result = compute_round(inputs)
    t = {x.presentation_id: x.share for x in result.teams}
    s11 = next(s for s in result.students if s.student_id == 11)
    assert s11.review_score == pytest.approx(1.10 * t[2] * s11.shares[2] + t[3] * s11.shares[3])
    # One remark on one team is a review too.
    remark = _class_inputs(missing_review_policy="default")
    remark.reviews = [*inputs.reviews, ScoredReview("s:11", 11, 3, {"b": 4})]
    s11 = next(s for s in compute_round(remark).students if s.student_id == 11)
    assert s11.review_score == pytest.approx(1.10 * sum(t[p] * n for p, n in s11.shares.items()))
    # The other choices know no defaults, so they give nothing extra.
    inputs.missing_review_policy = "missing"
    result = compute_round(inputs)
    t = {x.presentation_id: x.share for x in result.teams}
    s11 = next(s for s in result.students if s.student_id == 11)
    assert s11.review_score == pytest.approx(t[2])


def test_the_count_says_how_many_reviews_were_sent_and_how_many_filled_in():
    inputs = _class_inputs(missing_review_policy="default")
    owed = {p: sum(o.presentation_id == p and not o.exempt for o in inputs.obligations) for p in inputs.presentations}
    inputs.reviews = [r for r in inputs.reviews if r.student_id != 12 and (r.student_id, r.presentation_id) != (11, 3)]
    inputs.reviews.append(ScoredReview(LLM_REVIEWER, None, 3, dict(inputs.reviews[0].scores)))
    for t in compute_round(inputs).teams:
        written = sum(r.presentation_id == t.presentation_id and r.reviewer != LLM_REVIEWER for r in inputs.reviews)
        assert t.student_reviews == written  # the AI is not a student
        assert t.student_reviews + t.filled_reviews == owed[t.presentation_id]
    assert sum(t.filled_reviews for t in compute_round(inputs).teams) == 3
    inputs.missing_review_policy = "missing"
    assert all(t.filled_reviews == 0 for t in compute_round(inputs).teams)


def test_default_policy_leaves_excused_reviews_out():
    inputs = _class_inputs(missing_review_policy="default")
    inputs.reviews = [r for r in inputs.reviews if r.student_id != 12]
    inputs.obligations = [Obligation(o.student_id, o.presentation_id, o.student_id == 12) for o in inputs.obligations]
    s12 = next(s for s in compute_round(inputs).students if s.student_id == 12)
    assert "imputed_review_score" in s12.flags and "default_reviews" not in s12.flags


def test_default_policy_gives_no_weight_to_skipped_teams_when_a_student_gave_only_zeros():
    reviews = [_rev(1, 10, 0), _rev(1, 11, 0)]
    shares = reviewer_shares(reviews, CRITERIA, {"s:1": {10, 11, 12}})
    assert shares["s:1"] == pytest.approx({10: 1 / 3, 11: 1 / 3, 12: 1 / 3})
