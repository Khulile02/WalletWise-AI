"""WalletWise Python Suggestions HTTP API.

Responsibilities:

- validate transaction input from Node
- preserve transaction IDs for evidence
- call the recurring-pattern engine
- validate the Python → Node response contract
- never perform financial mutations

Python detects patterns.

Node remains the financial authority.
"""

from math import isfinite
from typing import (
    Literal,
    Optional,
)

from fastapi import (
    FastAPI,
    HTTPException,
)

from fastapi.encoders import (
    jsonable_encoder,
)

from fastapi.exceptions import (
    RequestValidationError,
)

from fastapi.responses import (
    JSONResponse,
)

from pydantic import (
    BaseModel,
    Field,
    field_validator,
)

from date_utils import (
    parse_date,
)

from suggestion_engine import (
    generate_suggestions,
)


# ======================================================
# APP
# ======================================================

app = FastAPI(
    title=(
        "WalletWise Suggestion Service"
    ),

    description=(
        "Pattern-detection service for recurring "
        "financial transactions. Python provides "
        "evidence and predictions; Node remains "
        "the financial authority."
    ),

    version="2.0.0",
)


# ======================================================
# SAFE VALIDATION ERROR SERIALIZATION
#
# JSON input such as 1e400 may become Infinity.
#
# Pydantic rejects it correctly, but the raw invalid
# value may appear inside its validation error.
#
# Convert non-finite values to strings before FastAPI
# serializes the response.
# ======================================================

def json_safe_validation_error(
    value,
):
    if (
        isinstance(
            value,
            float,
        )
        and
        not isfinite(
            value
        )
    ):
        return str(
            value
        )

    if isinstance(
        value,
        list,
    ):
        return [
            json_safe_validation_error(
                item
            )
            for item in value
        ]

    if isinstance(
        value,
        dict,
    ):
        return {
            key:
                json_safe_validation_error(
                    item
                )
            for (
                key,
                item,
            ) in value.items()
        }

    return value


# ======================================================
# REQUEST VALIDATION ERROR
# ======================================================

@app.exception_handler(
    RequestValidationError
)
async def handle_request_validation_error(
    request,
    error,
):
    errors = (
        json_safe_validation_error(
            jsonable_encoder(
                error.errors()
            )
        )
    )

    return JSONResponse(
        status_code=422,

        content={
            "detail":
                errors,
        },
    )


# ======================================================
# TRANSACTION INPUT
#
# IMPORTANT:
#
# IDs are optional because the legacy endpoint may still
# submit transactions without IDs.
#
# Ongoing WalletWise Suggestions should include the
# canonical Transaction.id so Python can return:
#
# evidence.transactionIds
# ======================================================

class TransactionInput(
    BaseModel
):
    # Canonical WalletWise Transaction ID.
    id: Optional[str] = None

    # Backward-compatible alternative ID shapes.
    transactionId: Optional[str] = None

    transaction_id: Optional[str] = None

    # Merchant used for recurring grouping.
    merchant: Optional[str] = None

    # Valid JSON number only.
    amount: float = Field(
        strict=True,
        allow_inf_nan=False,
    )

    # Exact YYYY-MM-DD.
    date: str

    # ==================================================
    # ID VALIDATION
    # ==================================================

    @field_validator(
        "id",
        "transactionId",
        "transaction_id",
    )
    @classmethod
    def validate_optional_id(
        cls,
        value,
    ):
        if value is None:
            return None

        value = value.strip()

        if not value:
            return None

        return value

    # ==================================================
    # MERCHANT
    # ==================================================

    @field_validator(
        "merchant",
    )
    @classmethod
    def validate_merchant(
        cls,
        value,
    ):
        if value is None:
            return None

        value = value.strip()

        if not value:
            return None

        return value

    # ==================================================
    # DATE
    # ==================================================

    @field_validator(
        "date",
    )
    @classmethod
    def validate_transaction_date(
        cls,
        value,
    ):
        if (
            parse_date(
                value
            )
            is None
        ):
            raise ValueError(
                "date must be a valid date in YYYY-MM-DD format"
            )

        return value


# ======================================================
# SUGGESTION REQUEST
# ======================================================

class SuggestionRequest(
    BaseModel
):
    transactions: list[
        TransactionInput
    ] = Field(
        min_length=1
    )

    referenceDate: Optional[
        str
    ] = None

    @field_validator(
        "referenceDate",
    )
    @classmethod
    def validate_reference_date(
        cls,
        value,
    ):
        if (
            value is not None
            and
            parse_date(
                value
            )
            is None
        ):
            raise ValueError(
                "referenceDate must be a valid date in YYYY-MM-DD format"
            )

        return value

# ======================================================
# RESPONSE EVIDENCE
# ======================================================

class SuggestionEvidence(
    BaseModel
):
    occurrenceCount: int = Field(
        ge=0
    )

    observedDateCount: Optional[
        int
    ] = Field(
        default=None,
        ge=0,
    )

    matchingDateCount: Optional[
        int
    ] = Field(
        default=None,
        ge=0,
    )

    billingDay: Optional[
        int
    ] = Field(
        default=None,
        ge=1,
        le=31,
    )

    patternCoverage: Optional[
        float
    ] = Field(
        default=None,
        ge=0,
        le=1,
    )

    monthlyGapRatio: Optional[
        float
    ] = Field(
        default=None,
        ge=0,
        le=1,
    )

    averageIntervalDays: Optional[
        float
    ] = Field(
        default=None,
        ge=0,
    )

    intervalStdDevDays: Optional[
        float
    ] = Field(
        default=None,
        ge=0,
    )

    matchingAverageIntervalDays: Optional[
        float
    ] = Field(
        default=None,
        ge=0,
    )

    matchingIntervalStdDevDays: Optional[
        float
    ] = Field(
        default=None,
        ge=0,
    )

    averageAmount: float = Field(
        ge=0
    )

    minimumAmount: float = Field(
        ge=0
    )

    maximumAmount: float = Field(
        ge=0
    )

    amountStdDev: float = Field(
        ge=0
    )

    amountVariancePercentage: float = Field(
        ge=0
    )

    amountMaxDeviationPercentage: float = Field(
        ge=0
    )

    isAmountConsistent: bool

    lastSeenDate: Optional[
        str
    ] = None

    transactionIds: list[
        str
    ] = Field(
        default_factory=list
    )


# ======================================================
# RECURRING SUGGESTION RESPONSE
# ======================================================

class RecurringSuggestionOutput(
    BaseModel
):
    type: Literal[
        "RECURRING_PAYMENT"
    ]

    merchant: str = Field(
        min_length=1
    )

    merchantKey: str = Field(
        min_length=1
    )

    expectedAmount: float = Field(
        gt=0
    )

    amountType: Literal[
        "FIXED",
        "VARIABLE",
    ]

    frequency: Literal[
        "MONTHLY"
    ]

    predictedNextDate: Optional[
        str
    ] = None

    daysUntilDue: Optional[
        int
    ] = None

    confidence: float = Field(
        ge=0,
        le=1,
    )

    confidenceLevel: Literal[
        "STRONG",
        "GOOD",
        "POSSIBLE",
        "LOW",
    ]

    score: int = Field(
        ge=0,
        le=100,
    )

    reason: str = Field(
        min_length=1
    )

    evidence: SuggestionEvidence

    # ==================================================
    # TEMPORARY BACKWARD-COMPATIBILITY FIELDS
    # ==================================================

    occurrenceCount: int = Field(
        ge=0
    )

    suggestedAmount: float = Field(
        gt=0
    )

    lastSeen: Optional[
        str
    ] = None

    averageIntervalDays: Optional[
        float
    ] = Field(
        default=None,
        ge=0,
    )


# ======================================================
# RESPONSE WRAPPER
#
# Keep the same outer response shape Node already uses:
#
# {
#   success: true,
#   data: {
#     count,
#     suggestions
#   }
# }
# ======================================================

class SuggestionResponseData(
    BaseModel
):
    count: int = Field(
        ge=0
    )

    suggestions: list[
        RecurringSuggestionOutput
    ]


class SuggestionResponse(
    BaseModel
):
    success: Literal[
        True
    ]

    data: SuggestionResponseData


# ======================================================
# HEALTH
#
# GET /health
# ======================================================

@app.get(
    "/health"
)
def health():
    return {
        "success":
            True,

        "service":
            "walletwise-suggestions",

        "status":
            "OK",

        "version":
            "2.0.0",

        "role":
            "PATTERN_EVIDENCE",
    }


# ======================================================
# GENERATE SUGGESTIONS
#
# POST /suggestions
# ======================================================

@app.post(
    "/suggestions",
    response_model=SuggestionResponse,
)
def create_suggestions(
    request: SuggestionRequest,
):
    # ==================================================
    # PYDANTIC → DICTIONARY
    #
    # exclude_none keeps the payload compact while
    # preserving Transaction IDs when present.
    # ==================================================

    transactions = [
        transaction.model_dump(
            exclude_none=True
        )
        for transaction
        in request.transactions
    ]

    try:
        suggestions = (
            generate_suggestions(
                transactions,

                reference_date=(
                    request.referenceDate
                ),
            )
        )

    except ValueError as error:
        # HTTP input errors are already Pydantic 422.
        #
        # This represents a deeper engine/domain contract
        # failure.
        raise HTTPException(
            status_code=400,
            detail=str(
                error
            ),
        ) from error

    return {
        "success":
            True,

        "data": {
            "count":
                len(
                    suggestions
                ),

            "suggestions":
                suggestions,
        },
    }