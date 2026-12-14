import json
from typing import Any
from urllib.parse import quote

import httpx

from app.config import FrappeConfigurationError, get_settings


class RegistrationError(Exception):
    pass


class FrappeRegistrationUnavailable(Exception):
    pass


async def username_or_email_exists(username: str, email: str) -> bool:
    base_url, api_key, api_secret = get_settings().require_frappe_credentials()
    headers = {
        "Authorization": f"token {api_key}:{api_secret}",
        "Accept": "application/json",
    }

    try:
        async with httpx.AsyncClient(
            base_url=base_url,
            headers=headers,
            timeout=httpx.Timeout(15),
        ) as client:
            filters = [
                ["User", "name", "=", email],
                ["User", "username", "=", username],
            ]
            # Frappe resource GET for each exact identity avoids broad public exposure.
            email_response = await client.get(
                "/api/resource/User/" + quote(email, safe="")
            )
            if email_response.status_code == 200:
                return True
            if email_response.status_code not in (403, 404):
                email_response.raise_for_status()

            username_params = {
                "fields": json.dumps(["name"]),
                "filters": json.dumps([["username", "=", username]]),
                "limit_page_length": "1",
            }
            username_response = await client.get(
                "/api/resource/User",
                params=username_params,
            )
            username_response.raise_for_status()
            username_payload: Any = username_response.json()
            if isinstance(username_payload, dict) and username_payload.get("data"):
                return True
            return False
    except FrappeConfigurationError:
        raise
    except (httpx.HTTPError, ValueError):
        raise FrappeRegistrationUnavailable(
            "Unable to verify account availability."
        ) from None


async def create_website_user(
    *,
    full_name: str,
    username: str,
    email: str,
    password: str,
) -> str:
    base_url, api_key, api_secret = get_settings().require_frappe_credentials()
    headers = {
        "Authorization": f"token {api_key}:{api_secret}",
        "Accept": "application/json",
    }

    try:
        async with httpx.AsyncClient(
            base_url=base_url,
            headers=headers,
            timeout=httpx.Timeout(20),
        ) as client:
            response = await client.post(
                "/api/resource/User",
                json={
                    "email": email,
                    "first_name": full_name,
                    "username": username,
                    "enabled": 1,
                    "send_welcome_email": 0,
                    "user_type": "Website User",
                    "new_password": password,
                    "roles": [],
                },
            )
            if response.status_code in (409,):
                raise RegistrationError("An account with this email or username already exists.")
            if response.status_code in (400, 422):
                raise RegistrationError("The account could not be created with the supplied details.")
            response.raise_for_status()
            payload = response.json()
            if not isinstance(payload, dict) or not isinstance(payload.get("data"), dict):
                raise FrappeRegistrationUnavailable(
                    "Frappe did not confirm account creation."
                )
            created_name = payload["data"].get("name")
            if not isinstance(created_name, str) or not created_name:
                raise FrappeRegistrationUnavailable(
                    "Frappe did not confirm account creation."
                )
            return created_name
    except FrappeConfigurationError:
        raise
    except RegistrationError:
        raise
    except (httpx.HTTPError, ValueError):
        raise FrappeRegistrationUnavailable(
            "Unable to create the account."
        ) from None
