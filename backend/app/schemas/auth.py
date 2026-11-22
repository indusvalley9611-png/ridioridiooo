"""NEXORA RIDE - Auth & Safety Schemas."""

from typing import Any

from pydantic import BaseModel, Field


class UserInfoResponse(BaseModel):
    """User profile information returned from verified Supabase token."""

    id: str = Field(..., description="Supabase user UUID (JWT 'sub')")
    phone: str | None = Field(None, description="Verified phone number")
    email: str | None = Field(None, description="User email address")
    role: str = Field("authenticated", description="Supabase auth role")
    is_admin: bool = Field(False, description="Whether user holds administrative role")
    app_metadata: dict[str, Any] | None = None
    user_metadata: dict[str, Any] | None = None


class SosAlertRequest(BaseModel):
    emergency_contact_phone: str = Field(..., description="E.164 emergency contact phone number")
    rider_name: str = Field(..., max_length=100, description="Rider name")
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    trip_id: str | None = Field(None, max_length=64)


class SosAlertResponse(BaseModel):
    success: bool
    message: str
    maps_url: str | None = None
    event_id: str | None = None
