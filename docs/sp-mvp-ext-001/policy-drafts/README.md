> **DRAFT for founder and counsel review, December 3, 2026. Not published, not approved, not reviewed by legal counsel. Never publish from this folder.**

# SP-MVP-EXT-001 policy drafts

Proposed changes to Splitpost's governance documents for the MVP scope extension (focus areas, AI classification of posts, goal-aware Discover, Clique loyalty). The reasoning is in [../09-PRIVACY-GOVERNANCE-RISK.md](../09-PRIVACY-GOVERNANCE-RISK.md).

Nothing here changes `docs/policies/**`. The app's policy registry can only publish files from `docs/policies/interim-1.0/` with a version of 1.0 or later and no placeholders (`docs/policies/PUBLISHING.md`), so nothing in this folder can be shown to members by accident.

| File | Base text | Proposed target version |
|---|---|---|
| [PRIVACY-NOTICE-FOCUS-AREAS-REDLINE-DRAFT.md](PRIVACY-NOTICE-FOCUS-AREAS-REDLINE-DRAFT.md) | Member Privacy Notice 1.1-interim DRAFT (`docs/sp-ux-002/policy-drafts/MEMBER-PRIVACY-NOTICE-1.1-DRAFT.md`, branch `claude/sp-ux-002-assessment`) | Folded into 1.1, or 1.2 if 1.1 is required first |
| [TERMS-REDLINE-DRAFT.md](TERMS-REDLINE-DRAFT.md) | Terms of Service 1.0-interim | 1.1-interim |
| [COMMUNITY-STANDARDS-REDLINE-DRAFT.md](COMMUNITY-STANDARDS-REDLINE-DRAFT.md) | Community Standards 1.0-interim | 1.1-interim |
| [REWARDS-RULES-REDLINE-DRAFT.md](REWARDS-RULES-REDLINE-DRAFT.md) | Rewards Rules 1.2 DRAFT (sp-ux-002 branch) | Folded into the next Rules version |
| [CONSTITUTION-REDLINE-DRAFT.md](CONSTITUTION-REDLINE-DRAFT.md) | Constitution v0.1 draft | v0.2 draft (not part of early access) |
| [CREATOR-GUIDANCE-DRAFT.md](CREATOR-GUIDANCE-DRAFT.md) | New | Help page, not a contract |

Markers used in the redlines: **[NEW]** added text; **[CHANGED]** replaced text (old and new shown); **[UNCHANGED]** kept; **[COUNSEL]** a point for legal review; **[FOUNDER]** a founder decision from section (d) of the assessment; **[DEPENDS]** wording that is only true once the named control is built.

Writing rules (from `docs/policies/README.md`): plain English, no em or en dashes, no claim of legal compliance, no invented economic values, and never a promise the code does not keep. Every [DEPENDS] marker must be resolved (the control built and tested) before a version containing it is published.
