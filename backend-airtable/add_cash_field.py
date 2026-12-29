"""Create the optional bank balance field. Never update any client records."""
import argparse
import os
from pathlib import Path

import requests
from dotenv import load_dotenv


def ensure_field(api, base, table, apply=False):
    url = f"https://api.airtable.com/v0/meta/bases/{base}/tables"
    response = api.get(url, timeout=20)
    response.raise_for_status()
    target = next((row for row in response.json()["tables"]
                   if table in (row["name"], row["id"])), None)
    if not target:
        raise ValueError("Configured Airtable table was not found.")
    for field in target["fields"]:
        if field["name"] == "cash_at_bank":
            if field["type"] not in ("number", "currency"):
                raise ValueError("Existing cash_at_bank must be numeric. No changes made.")
            return "Numeric cash_at_bank already exists."
    if not apply:
        return "Missing cash_at_bank. Use --apply to add a blank numeric column."
    response = api.post(f"{url}/{target['id']}/fields", timeout=20, json={
        "name": "cash_at_bank", "type": "number", "options": {"precision": 2},
        "description": "Total INR bank cash including emergency_fund and lumpsum_kept_aside. "
                       "Exclude fixed deposits and other separately listed holdings. Leave blank if unknown.",
    })
    response.raise_for_status()
    if response.json().get("name") != "cash_at_bank":
        raise ValueError("Airtable did not confirm the new field.")
    return "Added cash_at_bank. No balances populated."


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    load_dotenv(Path(__file__).resolve().parents[1] / ".env")
    with requests.Session() as api:
        api.headers["Authorization"] = "Bearer " + os.environ["AIRTABLE_TOKEN"]
        print(ensure_field(api, os.environ["AIRTABLE_BASE_ID"],
                           os.getenv("AIRTABLE_TABLE", "Table 1"), args.apply))
