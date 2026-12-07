from fastapi import FastAPI, Depends, HTTPException, status, UploadFile, File
from sqlalchemy.orm import Session
from passlib.context import CryptContext
from fastapi.middleware.cors import CORSMiddleware
from uuid import UUID
import os

from app.dependencies import get_db, get_current_user
from app.models import User, Note
from app.schemas import (
    UserCreate,
    UserResponse,
    UserLogin,
    TokenResponse,
    NoteCreate,
    NoteResponse,
)
from app.security import create_access_token
from app.storage import save_upload, delete_stored_file, open_stored_file

app = FastAPI()

cors_origins = [
    o.strip()
    for o in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Password hashing configuration
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


@app.get("/")
def home():
    return {"message": "Welcome to MyVault API"}


@app.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register_user(user: UserCreate, db: Session = Depends(get_db)):

    # Check if email already exists
    existing_user = db.query(User).filter(User.email == user.email).first()

    if existing_user:
        raise HTTPException(
            status_code=400,
            detail="Email already registered"
        )

    # Hash the password
    hashed_password = pwd_context.hash(user.password)

    # Create new user
    new_user = User(
        email=user.email,
        hashed_password=hashed_password
    )

    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    return new_user


@app.post("/login", response_model=TokenResponse)
def login_user(user: UserLogin, db: Session = Depends(get_db)):

    # Find user by email
    existing_user = db.query(User).filter(
        User.email == user.email
    ).first()

    if not existing_user:
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password"
        )

    # Verify password
    if not pwd_context.verify(
        user.password,
        existing_user.hashed_password
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password"
        )

    # Generate JWT token
    access_token = create_access_token(
        data={"sub": str(existing_user.id)}
    )

    return {
        "access_token": access_token,
        "token_type": "bearer"
    }


@app.get("/me", response_model=UserResponse)
def get_my_profile(
    current_user: User = Depends(get_current_user)
):
    return current_user


@app.post("/notes", response_model=NoteResponse, status_code=201)
def create_note(
    note: NoteCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    new_note = Note(text=note.text, user_id=current_user.id)
    db.add(new_note)
    db.commit()
    db.refresh(new_note)

    return new_note


@app.get("/allNotes", response_model=list[NoteResponse])
def get_notes(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    notes = db.query(Note).filter(
        Note.user_id == current_user.id
    ).all()
    return notes


@app.put("/notes/{note_id}", response_model=NoteResponse)
def update_note(
    note_id: UUID,
    note_data: NoteCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    note = db.query(Note).filter(
        Note.id == note_id,
        Note.user_id == current_user.id
    ).first()

    if note is None:
        raise HTTPException(
            status_code=404,
            detail="Note not found"
        )
    note.text = note_data.text
    db.commit()
    db.refresh(note)
    return note


@app.delete("/notes/{note_id}")
def delete_note(
    note_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    note = db.query(Note).filter(
        Note.id == note_id,
        Note.user_id == current_user.id
    ).first()

    if note is None:
        raise HTTPException(
            status_code=404,
            detail="Note not found"
        )

    old_path = note.file_path

    db.delete(note)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    delete_stored_file(old_path)

    return {
        "message": "Note deleted successfully"
    }


@app.post("/notes/upload", response_model=NoteResponse, status_code=201)
async def upload_file(
    file: UploadFile = File(...),
    text: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    file_name, file_path = await save_upload(file)

    new_note = Note(
        text=text,
        file_name=file_name,
        file_path=file_path,
        user_id=current_user.id,
    )
    db.add(new_note)
    try:
        db.commit()
        db.refresh(new_note)
    except Exception:
        db.rollback()
        delete_stored_file(file_path)
        raise
    return new_note


@app.get("/notes/files", response_model=list[NoteResponse])
def get_my_files(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    files = db.query(Note).filter(
        Note.user_id == current_user.id,
        Note.file_name.isnot(None),
    ).all()
    return files


@app.post("/notes/{note_id}/attachment", response_model=NoteResponse)
async def upload_attachment(
    note_id: UUID,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    note = db.query(Note).filter(
        Note.id == note_id,
        Note.user_id == current_user.id,
    ).first()

    if note is None:
        raise HTTPException(
            status_code=404,
            detail="Note not found",
        )

    old_path = note.file_path

    # Save new file first; only remove old file after DB commit succeeds
    file_name, file_path = await save_upload(file)

    note.file_name = file_name
    note.file_path = file_path

    try:
        db.commit()
        db.refresh(note)
    except Exception:
        db.rollback()
        delete_stored_file(file_path)
        raise

    if old_path and old_path != file_path:
        delete_stored_file(old_path)

    return note


@app.get("/notes/{note_id}/attachment")
def download_attachment(
    note_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    note = db.query(Note).filter(
        Note.id == note_id,
        Note.user_id == current_user.id,
    ).first()

    if note is None or not note.file_path:
        raise HTTPException(status_code=404, detail="Attachment not found")

    return open_stored_file(note.file_path, note.file_name)


@app.delete("/notes/{note_id}/attachment", response_model=NoteResponse)
def delete_attachment(
    note_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    note = db.query(Note).filter(
        Note.id == note_id,
        Note.user_id == current_user.id,
    ).first()

    if note is None:
        raise HTTPException(status_code=404, detail="Note not found")

    old_path = note.file_path

    note.file_name = None
    note.file_path = None

    try:
        db.commit()
        db.refresh(note)
    except Exception:
        db.rollback()
        raise

    delete_stored_file(old_path)

    return note
