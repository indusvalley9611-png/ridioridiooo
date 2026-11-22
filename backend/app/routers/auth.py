"""NEXORA RIDE - Auth Router.

Authentication is strictly managed via Supabase Auth (JWT).
Endpoints:
- GET /api/v1/auth/me: Returns verified user id and claims from the Supabase JWT.
"""

from fastapi import APIRouter, Depends

from backend.app.auth import AuthenticatedUser, get_current_user
from backend.app.schemas.auth import UserInfoResponse

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.get("/me", response_model=UserInfoResponse, summary="Get verified user profile")
def get_authenticated_user_profile(
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Returns the authenticated identity verified cryptographically from the Supabase JWT."""
    return UserInfoResponse(
        id=user.user_id,
        phone=user.phone,
        email=user.email,
        role=user.role,
        is_admin=user.is_admin,
        app_metadata=user.app_metadata,
        user_metadata=user.user_metadata,
    )
