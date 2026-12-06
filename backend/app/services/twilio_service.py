"""NEXORA RIDE - Twilio Service.

Handles:
1. 24x7 Emergency SOS SMS Dispatch with live GPS coordinates
2. Carpool Boarding Pass & Driver Start PIN SMS delivery
"""

import logging
import re
from typing import Any

from twilio.base.exceptions import TwilioRestException
from twilio.rest import Client

from backend.app.config import settings

logger = logging.getLogger("nexora.twilio")


class TwilioService:
    def __init__(self):
        self._client: Client | None = None
        self._reinitialize()

    def _reinitialize(self) -> None:
        """Initializes or refreshes the underlying Twilio client from settings."""
        # Never initialize a paid SMS client unless the capability is explicitly enabled.
        # The API endpoints already return a failure/503 when no client is configured.
        if not settings.TWILIO_SMS_ENABLED or (
            settings.ENVIRONMENT == "staging" and settings.STAGING_SMS_DISABLED
        ):
            self._client = None
            self.from_phone = None
            return
        account_sid = (
            settings.TWILIO_ACCOUNT_SID.get_secret_value().strip()
            if settings.TWILIO_ACCOUNT_SID
            else None
        )
        auth_token = (
            settings.TWILIO_AUTH_TOKEN.get_secret_value().strip()
            if settings.TWILIO_AUTH_TOKEN
            else None
        )
        self.from_phone = (
            settings.TWILIO_PHONE_NUMBER.strip() if settings.TWILIO_PHONE_NUMBER else None
        )

        if account_sid and auth_token and self.from_phone:
            try:
                self._client = Client(account_sid, auth_token)
                logger.info("Twilio client initialized successfully.")
            except Exception as e:
                logger.error("Failed to initialize Twilio client: %s", e)
                self._client = None
        else:
            self._client = None

    @property
    def is_configured(self) -> bool:
        return bool(self._client and self.from_phone)

    @staticmethod
    def normalize_e164(phone: str) -> str:
        """Validates and normalizes phone number to strict E.164 format."""
        clean = re.sub(r"[\s\-\(\)]", "", phone.strip())
        if not clean.startswith("+"):
            if len(clean) == 10 and clean.isdigit():
                clean = f"+91{clean}"
            elif len(clean) == 12 and clean.startswith("91") and clean.isdigit():
                clean = f"+{clean}"
            else:
                clean = f"+{clean}"

        # Strict E.164 check: + followed by 7 to 15 digits
        if not re.match(r"^\+[1-9]\d{6,14}$", clean):
            raise ValueError(f"Invalid phone number format: '{phone}'. Must be valid E.164.")
        return clean

    def send_emergency_sos(
        self,
        to_phone: str,
        rider_name: str,
        latitude: float,
        longitude: float,
        trip_id: str | None = None,
    ) -> dict[str, Any]:
        """Dispatch live GPS SOS alert via Twilio SMS to trusted contact."""
        try:
            normalized_phone = self.normalize_e164(to_phone)
        except ValueError as e:
            return {"success": False, "error": str(e), "maps_url": None}

        # Sanitize rider_name: remove control characters, newlines, URLs, limit length
        clean_name = re.sub(r"[\r\n\t]", " ", rider_name)
        clean_name = re.sub(r"https?://\S+", "", clean_name).strip()[:50] or "Rider"

        clean_trip_id = re.sub(r"[^\w\-]", "", trip_id)[:32] if trip_id else "URGENT"

        maps_link = f"https://maps.google.com/?q={latitude:.5f},{longitude:.5f}"
        body = (
            f"🚨 EMERGENCY ALERT (NEXORA RIDE): {clean_name} triggered emergency SOS during their ride. "
            f"Live Location: {maps_link}. Trip Ref: {clean_trip_id}. Please check immediately."
        )

        if not self.is_configured:
            logger.warning("Twilio is not configured; cannot dispatch emergency SOS.")
            return {
                "success": False,
                "error": "SMS gateway is currently unavailable. Please call local emergency services directly.",
                "maps_url": maps_link,
            }

        try:
            msg = self._client.messages.create(
                body=body,
                from_=self.from_phone,
                to=normalized_phone,
            )
            return {
                "success": True,
                "message_sid": msg.sid,
                "status": msg.status,
                "maps_url": maps_link,
            }
        except TwilioRestException as e:
            logger.error("Twilio SMS sending failed: %s", e)
            return {
                "success": False,
                "error": str(e.msg or "Twilio SMS dispatch failed"),
                "maps_url": maps_link,
            }
        except Exception as e:
            logger.error("Unexpected error in Twilio SMS dispatch: %s", e)
            return {
                "success": False,
                "error": "SMS service error occurred while dispatching alert.",
                "maps_url": maps_link,
            }

    def send_booking_pass_sms(
        self,
        to_phone: str,
        booking_code: str,
        origin: str,
        destination: str,
        boarding_pin: str,
    ) -> dict[str, Any]:
        """Send carpool digital boarding pass code & 4-digit driver PIN."""
        try:
            normalized_phone = self.normalize_e164(to_phone)
        except ValueError as e:
            return {"success": False, "error": str(e)}

        body = (
            f"✅ NEXORA RIDE Confirmed: {origin} → {destination}.\n"
            f"Pass Code: {booking_code}\n"
            f"Driver PIN: {boarding_pin}\n"
            f"Show this PIN to your verified driver at pickup."
        )

        if not self.is_configured:
            return {"success": False, "error": "Twilio SMS service is not configured."}

        try:
            msg = self._client.messages.create(
                body=body,
                from_=self.from_phone,
                to=normalized_phone,
            )
            return {"success": True, "message_sid": msg.sid}
        except TwilioRestException as e:
            logger.error("Twilio boarding pass SMS failed: %s", e)
            return {"success": False, "error": str(e.msg or "Twilio dispatch error")}
        except Exception as e:
            logger.error("Unexpected error in Twilio boarding pass SMS: %s", e)
            return {"success": False, "error": str(e)}


twilio_service = TwilioService()
