import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base

# Prefer DATABASE_URL from the environment (EC2/.env). Local Compose falls back
# to the docker-compose Postgres service hostname "database".
DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql+psycopg://myvault_user:myvault_password@database:5432/myvault_db",
)

engine = create_engine(DATABASE_URL)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)

Base = declarative_base()
