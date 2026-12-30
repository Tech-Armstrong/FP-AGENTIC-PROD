"""Shared test setup for backend-airtable.

The API tests mock Airtable, so they must run in Airtable mode even when the
developer's .env sets CLIENT_STORE=postgres. load_dotenv() never overrides a
variable that is already set, so setting it here (before main is imported) wins.
test_postgres_store.py switches main.CLIENT_STORE to "postgres" itself.
"""
import os

os.environ["CLIENT_STORE"] = "airtable"
