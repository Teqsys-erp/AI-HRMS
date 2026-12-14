from typing import Literal, TypeGuard, cast


FrontendCandidateApplicationStatus = Literal[
    "Applied",
    "Resume Screening",
    "Shortlisted for First Aptitude Round",
    "Rejected at Resume Screening",
    "Shortlisted",
    "Shortlisted for Aptitude",
    "Not Qualified for Aptitude",
    "Aptitude In Progress",
    "Aptitude Passed",
    "Aptitude Failed",
    "Shortlisted for AI Interview",
    "AI Interview Completed",
    "HR Review",
    "Interviewed",
    "Offer",
    "Accepted",
    "Rejected",
]
FrappeCandidateApplicationStatus = Literal[
    "Applied",
    "Screening",
    "Interviewing",
    "Offered",
    "Rejected",
]

FRONTEND_TO_FRAPPE_STATUS: dict[
    FrontendCandidateApplicationStatus,
    FrappeCandidateApplicationStatus,
] = {
    "Applied": "Applied",
    "Resume Screening": "Screening",
    "Shortlisted for First Aptitude Round": "Screening",
    "Rejected at Resume Screening": "Rejected",
    "Shortlisted": "Screening",
    "Shortlisted for Aptitude": "Screening",
    "Not Qualified for Aptitude": "Rejected",
    "Aptitude In Progress": "Screening",
    "Aptitude Passed": "Screening",
    "Aptitude Failed": "Rejected",
    "Shortlisted for AI Interview": "Interviewing",
    "AI Interview Completed": "Interviewing",
    "HR Review": "Screening",
    "Interviewed": "Interviewing",
    "Offer": "Offered",
    "Accepted": "Offered",
    "Rejected": "Rejected",
}

FRAPPE_TO_FRONTEND_STATUS: dict[
    str,
    FrontendCandidateApplicationStatus,
] = {
    "applied": "Applied",
    "open": "Applied",
    "screening": "Shortlisted",
    "shortlisted": "Shortlisted",
    "interviewing": "Interviewed",
    "interviewed": "Interviewed",
    "offered": "Offer",
    "offer": "Offer",
    "accepted": "Offer",
    "rejected": "Rejected",
}


def is_frontend_candidate_status(
    value: str,
) -> TypeGuard[FrontendCandidateApplicationStatus]:
    return value in FRONTEND_TO_FRAPPE_STATUS


def map_frontend_status_to_frappe(
    value: str,
) -> FrappeCandidateApplicationStatus:
    try:
        return FRONTEND_TO_FRAPPE_STATUS[
            cast(FrontendCandidateApplicationStatus, value)
        ]
    except KeyError as error:
        raise ValueError(f"Unsupported candidate application status: {value}") from error


def map_frappe_status_to_frontend(
    value: str,
) -> FrontendCandidateApplicationStatus | None:
    if not isinstance(value, str):
        return None
    return FRAPPE_TO_FRONTEND_STATUS.get(value.strip().casefold())
