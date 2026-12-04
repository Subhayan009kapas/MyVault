
from uuid import UUID
from pydantic import BaseModel, EmailStr
from datetime import datetime

class UserCreate(BaseModel):
    email: EmailStr
    password: str


class UserResponse(BaseModel):
    id: UUID
    email: EmailStr

    class Config:
        from_attributes = True

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class TokenResponse(BaseModel):
    access_token: str
    token_type: str

class NoteCreate(BaseModel):
    text: str | None = None

class NoteResponse(BaseModel):
    id: UUID
    user_id: UUID
    text: str | None
    file_name: str | None
    created_at: datetime

    class Config:
        from_attributes = True