import os
from pathlib import Path
from uuid import uuid4

import boto3
from botocore.exceptions import ClientError
from fastapi import HTTPException, UploadFile
from fastapi.responses import FileResponse, StreamingResponse

UPLOAD_DIR = Path("uploads")
UPLOAD_DIR.mkdir(exist_ok=True)

S3_BUCKET = os.getenv("S3_BUCKET", "").strip()
AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB
ALLOWED_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".txt"}

MEDIA_TYPES = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".txt": "text/plain",
}

s3 = boto3.client("s3", region_name=AWS_REGION) if S3_BUCKET else None


def using_s3() -> bool:
    return bool(S3_BUCKET and s3)


def _is_s3_key(file_path: str) -> bool:
    return file_path.startswith("uploads/") and not Path(file_path).exists()


async def save_upload(file: UploadFile) -> tuple[str, str]:
    """Validate and store a file. Returns (original_name, s3_key_or_local_path)."""
    original_name = Path(file.filename or "").name
    if not original_name:
        raise HTTPException(status_code=400, detail="Filename is required")

    ext = Path(original_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail="File type not allowed")

    unique_name = f"{uuid4()}{ext}"
    total_size = 0
    chunks: list[bytes] = []

    try:
        while chunk := await file.read(1024 * 1024):
            total_size += len(chunk)
            if total_size > MAX_FILE_SIZE:
                raise HTTPException(
                    status_code=400,
                    detail="File too large (max 10 MB)",
                )
            chunks.append(chunk)

        data = b"".join(chunks)

        if using_s3():
            key = f"uploads/{unique_name}"
            s3.put_object(
                Bucket=S3_BUCKET,
                Key=key,
                Body=data,
                ContentType=file.content_type or "application/octet-stream",
            )
            return original_name, key

        save_path = UPLOAD_DIR / unique_name
        try:
            save_path.write_bytes(data)
        except Exception:
            save_path.unlink(missing_ok=True)
            raise
        return original_name, str(save_path)
    finally:
        await file.close()


def delete_stored_file(file_path: str | None) -> None:
    if not file_path:
        return

    if using_s3() and (file_path.startswith("uploads/") or _is_s3_key(file_path)):
        try:
            s3.delete_object(Bucket=S3_BUCKET, Key=file_path)
        except ClientError:
            pass
        return

    if os.path.exists(file_path):
        os.remove(file_path)


def open_stored_file(file_path: str, file_name: str | None):
    ext = Path(file_name or file_path).suffix.lower()
    media_type = MEDIA_TYPES.get(ext)

    if using_s3() and (file_path.startswith("uploads/") or _is_s3_key(file_path)):
        try:
            obj = s3.get_object(Bucket=S3_BUCKET, Key=file_path)
        except ClientError as exc:
            raise HTTPException(
                status_code=404,
                detail="File missing on server",
            ) from exc

        filename = file_name or "file"
        return StreamingResponse(
            obj["Body"],
            media_type=media_type or obj.get("ContentType"),
            headers={
                "Content-Disposition": f'inline; filename="{filename}"',
            },
        )

    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File missing on server")

    return FileResponse(
        path=file_path,
        filename=file_name,
        media_type=media_type,
    )
