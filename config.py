from dotenv import load_dotenv
import os

load_dotenv()

BOT_TOKEN: str = os.environ["BOT_TOKEN"]

ADMIN_IDS: set[int] = {
    int(x.strip())
    for x in os.environ["ADMIN_IDS"].split(",")
    if x.strip()
}

DB_PATH: str = os.getenv("DB_PATH", "joins.db")
