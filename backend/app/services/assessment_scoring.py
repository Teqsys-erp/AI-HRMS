def calculate_assessment_score(
    *,
    mcq_score: int,
    mcq_count: int,
    coding_scores: list[int | None],
    coding_count: int,
) -> float | None:
    if (
        mcq_count < 1
        or coding_count < 0
        or len(coding_scores) != coding_count
        or not 0 <= mcq_score <= mcq_count
        or any(score is None for score in coding_scores)
    ):
        return None
    if any(score is not None and not 0 <= score <= 100 for score in coding_scores):
        raise ValueError("Coding scores must be between 0 and 100.")
    earned_points = mcq_score + sum(
        (score or 0) / 100 for score in coding_scores
    )
    return round(earned_points * 100 / (mcq_count + coding_count), 2)
