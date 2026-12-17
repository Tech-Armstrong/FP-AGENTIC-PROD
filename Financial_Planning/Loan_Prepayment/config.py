"""
Loan Prepayment Engine - thresholds (plan 0011).

Operational starting thresholds (spec §4). Validate against real cases before production.

Source: Armstrong_Capital_Loan_Prepayment_Engine_Final_Logic.docx. Rates are decimals.
Every value the spec leaves open is a named constant here so it can be tuned without
touching the engine.
"""

EMI_RATIO_CAUTION = 0.30          # ratio < 0.30 -> normal; 0.30 <= ratio <= 0.50 -> caution
EMI_RATIO_HIGH = 0.50             # ratio > 0.50 -> high stress
EMERGENCY_MONTHS = 6              # spec §5: reserve = 6 x essential monthly expenses
NEAR_TERM_GOAL_YEARS = 2          # goals due within 2 years are reserved
INFLATION_RATE = 0.06             # same as retirement_nodes default
DEFAULT_RETURN = 0.08             # same planning rate plan_goals uses
D_FAVOURED = 0.01                 # D >  +1pp -> favoured
D_UNFAVOURED = -0.01              # D <  -1pp -> retain investment
CANDIDATE_PCTS = (0.25, 0.50, 0.75, 1.00)
CAUTION_PCTS = (0.25, 0.50)
DETAIL_WINDOW_MONTHS = 120        # candidate payment dates searched; amortisation runs to closure
RECURRING_CADENCES = (1, 3, 6, 12)   # search parameters, not a fixed interval (spec §10)
DEFERRED_PCTS = (0.50, 1.00)
ROUND_TO = 1000                   # round candidate amounts DOWN to Rs 1,000, except an exact closing payment
MIN_PRACTICAL_PAYMENT = 10000     # floor when lender minimum unknown, so recurring doesn't generate Rs 37 payments
SIMILAR_ABS = 5000                # "similar benefit" = within max(Rs 5,000, 2% of best)
SIMILAR_REL = 0.02
GOAL_GAP_TOLERANCE = 1000         # Rs increase in total goal gap that counts as "goals harmed"
MAX_MONTHS = 600
# Stress component S, on post-EMI surplus ratio = (income - essential - EMIs) / income
S_BANDS = [(0.20, 0), (0.10, 25), (0.05, 50), (0.0, 75)]   # ratio >= threshold -> score; < 0 -> 100

EPS = 1e-9                        # float tolerance for band edges (exactly 30%, 8%, +1pp ...)
SKIPPED_REVIEWS_SHOWN = 12        # skipped recurring review months listed in the schedule
ALTERNATIVES_SHOWN = 5

REVIEW_TRIGGERS = [               # spec §6
    "significant cash inflow (bonus, sale proceeds, inheritance)",
    "fixed deposit or investment maturity",
    "an EMI ending or changing",
    "major expense",
    "goal funding change",
    "updated loan balance or interest rate",
]
